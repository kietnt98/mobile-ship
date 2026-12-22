import crypto from 'node:crypto';
import YAML from 'yaml';
import { describe, expect, it, vi } from 'vitest';
import { MobshipConfigSchema } from '../src/core/config/schema.js';
import {
  GitHubBuildRegistry,
  GitLabBuildRegistry,
  parseBuildTag,
} from '../src/core/registry/registry.js';
import { diffReviewSnapshots } from '../src/core/store/review-state.js';
import {
  dispatchReviewChangeNotifications,
  formatReviewTelegramHtml,
} from '../src/providers/notify/review-notify.js';
import {
  AppStoreConnectClient,
  createAppStoreConnectJwt,
  mapAppleReviewState,
} from '../src/providers/store/app-store.js';
import { GooglePlayClient, mapGooglePlayStatus } from '../src/providers/store/google-play.js';
import { renderFastfile } from '../src/templates/fastlane.js';
import {
  renderGitHubReleaseWorkflow,
  renderGitHubReviewTrackerWorkflow,
} from '../src/templates/github.js';

describe('Build Registry (GitHub Releases & GitLab Packages)', () => {
  it('parses build tags and lists GitHub Releases builds', async () => {
    expect(parseBuildTag('mobship-build/prod/1.4.0+55')).toEqual({
      env: 'prod',
      versionName: '1.4.0',
      buildNumber: '55',
    });

    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify([
          {
            id: 1,
            tag_name: 'mobship-build/prod/1.4.0+55',
            body: 'Release notes',
            html_url: 'https://github.com/org/app/releases/tag/mobship-build/prod/1.4.0+55',
            created_at: '2026-12-22T00:00:00Z',
            target_commitish: 'main',
            assets: [
              { name: 'app-prod.aab', browser_download_url: 'https://dl/app.aab', size: 2048 },
              { name: 'app-prod.ipa', browser_download_url: 'https://dl/app.ipa', size: 4096 },
            ],
          },
          {
            id: 2,
            tag_name: 'v1.0.0',
            html_url: 'https://github.com/org/app/releases/tag/v1.0.0',
            created_at: '2026-12-01T00:00:00Z',
            assets: [],
          },
        ]),
        { status: 200 },
      ),
    );

    const reg = new GitHubBuildRegistry({
      repository: 'org/app',
      token: 'ghp_test',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const builds = await reg.listBuilds(10);
    expect(builds).toHaveLength(1);
    expect(builds[0].buildId).toBe('prod/1.4.0+55');
    expect(builds[0].artifacts.map((a) => a.platform)).toEqual(['android', 'ios']);
  });

  it('lists GitLab Generic Package Registry builds', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes('/package_files')) {
        return new Response(
          JSON.stringify([{ file_name: 'app.aab', size: 1024 }]),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify([
          {
            id: 99,
            version: 'prod__2.0.0__88',
            created_at: '2026-12-22T01:00:00Z',
            _links: { web_path: '/org/app/-/packages/99' },
          },
        ]),
        { status: 200 },
      );
    });

    const reg = new GitLabBuildRegistry({
      repository: 'org/app',
      token: 'glpat_test',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const builds = await reg.listBuilds(10);
    expect(builds).toHaveLength(1);
    expect(builds[0].env).toBe('prod');
    expect(builds[0].versionName).toBe('2.0.0');
    expect(builds[0].buildNumber).toBe('88');
    expect(builds[0].artifacts[0].platform).toBe('android');
  });
});

describe('App Store Connect & Google Play Review Trackers', () => {
  it('mints ES256 JWT and polls App Store Connect versions', async () => {
    const { privateKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });

    const jwt = createAppStoreConnectJwt('KEY123', 'ISSUER456', privateKey);
    expect(jwt.split('.')).toHaveLength(3);

    expect(mapAppleReviewState('IN_REVIEW')).toBe('in_review');
    expect(mapAppleReviewState('READY_FOR_SALE')).toBe('live');
    expect(mapAppleReviewState('REJECTED')).toBe('rejected');

    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'ver-1',
              attributes: { versionString: '1.4.0', appVersionState: 'IN_REVIEW' },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const asc = new AppStoreConnectClient({
      keyId: 'KEY123',
      issuerId: 'ISSUER456',
      privateKeyPem: privateKey,
      appId: '1234567890',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const snaps = await asc.fetchLatestStatuses();
    expect(snaps).toHaveLength(1);
    expect(snaps[0].normalizedState).toBe('in_review');
    expect(snaps[0].versionName).toBe('1.4.0');
  });

  it('polls Google Play Android Publisher tracks via temporary edit', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });

    const saJson = JSON.stringify({
      type: 'service_account',
      project_id: 'demo',
      client_email: 'play@demo.iam.gserviceaccount.com',
      private_key: privateKey,
    });

    expect(mapGooglePlayStatus('completed')).toBe('live');
    expect(mapGooglePlayStatus('halted')).toBe('halted');

    const mockFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2.googleapis.com')) {
        return new Response(JSON.stringify({ access_token: 'ya29.play' }), { status: 200 });
      }
      if (url.endsWith('/edits') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'edit-1' }), { status: 200 });
      }
      if (url.endsWith('/tracks')) {
        return new Response(
          JSON.stringify({
            tracks: [
              {
                track: 'production',
                releases: [{ name: '1.4.0', versionCodes: ['55'], status: 'completed' }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 204 });
    });

    const gplay = new GooglePlayClient({
      packageName: 'com.demo.app',
      serviceAccountJson: saJson,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const snaps = await gplay.fetchLatestStatuses();
    expect(snaps).toHaveLength(1);
    expect(snaps[0].track).toBe('production');
    expect(snaps[0].normalizedState).toBe('live');
  });

  it('diffs review state without duplicate alerts and dispatches notifications', async () => {
    const snap1 = {
      key: 'app-store:1.4.0',
      store: 'app-store' as const,
      appIdentifier: '123',
      versionName: '1.4.0',
      rawStatus: 'IN_REVIEW',
      normalizedState: 'in_review' as const,
      consoleUrl: 'https://appstoreconnect.apple.com/apps/123/appstore',
      checkedAt: '2026-12-22T00:00:00Z',
    };

    const first = diffReviewSnapshots({ updatedAt: '', entries: {} }, [snap1]);
    expect(first.changes).toHaveLength(1);

    // Same status -> zero changes (no spam)
    const second = diffReviewSnapshots(first.nextState, [snap1]);
    expect(second.changes).toHaveLength(0);

    // Status transitions to READY_FOR_SALE -> 1 change
    const approvedSnap = {
      ...snap1,
      rawStatus: 'READY_FOR_SALE',
      normalizedState: 'live' as const,
    };
    const third = diffReviewSnapshots(second.nextState, [approvedSnap]);
    expect(third.changes).toHaveLength(1);
    expect(third.changes[0].previousRawStatus).toBe('IN_REVIEW');

    const html = formatReviewTelegramHtml('DemoApp', third.changes[0]);
    expect(html).toContain('IN_REVIEW -&gt; READY_FOR_SALE');

    const cfg = MobshipConfigSchema.parse({
      project: { name: 'DemoApp', type: 'flutter', platforms: ['android', 'ios'] },
      ci: { provider: 'github', repository: 'org/demo' },
      environments: { prod: {} },
      notifications: { telegram: { enabled: true }, discord: { enabled: true } },
    });

    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const results = await dispatchReviewChangeNotifications(cfg, third.changes, {
      envVars: {
        TELEGRAM_BOT_TOKEN: 'tg',
        TELEGRAM_CHAT_ID: '123',
        DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/2',
      },
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(results).toEqual([
      { channel: 'telegram', sent: true },
      { channel: 'discord', sent: true },
    ]);
  });
});

describe('Phase 4 CI & Fastlane Templates', () => {
  it('renders valid GitHub Release, Review Tracker YAML, and Fastlane release lanes', () => {
    const cfg = MobshipConfigSchema.parse({
      project: { name: 'DemoApp', type: 'flutter', platforms: ['android', 'ios'] },
      ci: { provider: 'github', repository: 'org/demo' },
      environments: { prod: {} },
    });

    const releaseYaml = renderGitHubReleaseWorkflow(cfg);
    expect((YAML.parse(releaseYaml) as { name: string }).name).toBe('Mobship Store Release');

    const trackerYaml = renderGitHubReviewTrackerWorkflow(cfg);
    expect((YAML.parse(trackerYaml) as { name: string }).name).toBe('Mobship Review Tracker');

    const fastfile = renderFastfile(cfg);
    expect(fastfile).toContain('upload_to_play_store');
    expect(fastfile).toContain('upload_to_app_store');
    expect(fastfile).toContain('upload_to_testflight');
  });
});
