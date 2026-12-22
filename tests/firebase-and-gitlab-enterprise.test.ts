import crypto from 'node:crypto';
import YAML from 'yaml';
import { describe, expect, it, vi } from 'vitest';
import { MobshipConfigSchema } from '../src/core/config/schema.js';
import {
  checkFirebasePreFlight,
  extractProjectNumberFromAppId,
  validateServiceAccountJson,
} from '../src/core/firebase/validator.js';
import { renderGitHubBuildWorkflow } from '../src/templates/github.js';
import { renderGitLabCiConfig } from '../src/templates/gitlab.js';

describe('Firebase Service Account Validator & Pre-Flight', () => {
  it('rejects google-services.json with a clear message', () => {
    const googleServices = JSON.stringify({
      project_info: { project_id: 'demo' },
      client: [{ client_info: { mobilesdk_app_id: '1:123:android:abc' } }],
    });
    const res = validateServiceAccountJson(googleServices);
    expect(res.valid).toBe(false);
    expect(res.error).toContain('google-services.json');
  });

  it('extracts project number from Firebase App ID', () => {
    expect(extractProjectNumberFromAppId('1:9876543210:android:abcdef1234')).toBe('9876543210');
    expect(extractProjectNumberFromAppId('1:11223344:ios:ffeeddcc')).toBe('11223344');
    expect(extractProjectNumberFromAppId('invalid')).toBeNull();
  });

  it('runs Firebase App Distribution pre-flight check for IAM & tester groups', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });

    const saRaw = JSON.stringify({
      type: 'service_account',
      project_id: 'demo-proj',
      client_email: 'firebase-adminsdk@demo-proj.iam.gserviceaccount.com',
      private_key: privateKey,
    });

    // Case 1: 403 IAM permission error
    const fetch403 = vi.fn(async (url: string) => {
      if (url.includes('oauth2.googleapis.com')) {
        return new Response(JSON.stringify({ access_token: 'ya29.test' }), { status: 200 });
      }
      return new Response('Forbidden', { status: 403 });
    });

    const res403 = await checkFirebasePreFlight({
      serviceAccountRaw: saRaw,
      projectNumber: '9876543210',
      expectedGroups: ['qa-test'],
      fetchImpl: fetch403 as unknown as typeof fetch,
    });
    expect(res403.ok).toBe(false);
    expect(res403.error).toContain('Firebase App Distribution Admin');

    // Case 2: Missing group detected
    const fetchGroups = vi.fn(async (url: string) => {
      if (url.includes('oauth2.googleapis.com')) {
        return new Response(JSON.stringify({ access_token: 'ya29.test' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          groups: [{ name: 'projects/9876543210/groups/qa-test', displayName: 'QA Test' }],
        }),
        { status: 200 },
      );
    });

    const resMissing = await checkFirebasePreFlight({
      serviceAccountRaw: saRaw,
      projectNumber: '9876543210',
      expectedGroups: ['qa-team'],
      fetchImpl: fetchGroups as unknown as typeof fetch,
    });
    expect(resMissing.ok).toBe(false);
    expect(resMissing.missingGroups).toEqual(['qa-team']);
    expect(resMissing.existingGroups).toEqual(['qa-test']);

    // Case 3: All groups exist
    const resOk = await checkFirebasePreFlight({
      serviceAccountRaw: saRaw,
      projectNumber: '9876543210',
      expectedGroups: ['qa-test'],
      fetchImpl: fetchGroups as unknown as typeof fetch,
    });
    expect(resOk.ok).toBe(true);
    expect(resOk.missingGroups).toEqual([]);
  });
});

describe('GitLab Enterprise & GitHub Actions Upgraded Templates', () => {
  it('renders valid GitLab Enterprise YAML with custom host, runner tags, CA cert, npm registry, Gradle cache, and firebase_url', () => {
    const config = MobshipConfigSchema.parse({
      project: { name: 'corp_app', type: 'flutter', platforms: ['android', 'ios'] },
      ci: {
        provider: 'gitlab',
        repository: 'mobile/corp-app',
        host: 'https://git.company.internal',
        cli_package: 'https://git.company.internal/devops/mobile-ship.git',
        gitlab: {
          runner_tags: {
            resolve: ['docker-internal'],
            android: ['android-linux-runner'],
            ios: ['macos-m3-runner'],
            notify: ['docker-internal'],
          },
          ca_cert_path: '/etc/ssl/certs/corp-ca.crt',
          npm_registry: 'https://npm.company.internal',
        },
      },
      environments: { dev: { firebase_groups: ['qa-test'] } },
      notifications: { telegram: { enabled: true } },
    });

    const yamlText = renderGitLabCiConfig(config);
    const parsed = YAML.parse(yamlText) as Record<string, Record<string, unknown>>;

    expect(parsed['mobship:resolve'].tags).toEqual(['docker-internal']);
    expect(parsed['mobship:build:android'].tags).toEqual(['android-linux-runner']);
    expect(parsed['mobship:build:ios'].tags).toEqual(['macos-m3-runner']);
    expect(parsed['mobship:notify:success'].tags).toEqual(['docker-internal']);
    expect(yamlText).toContain('NODE_EXTRA_CA_CERTS="/etc/ssl/certs/corp-ca.crt"');
    expect(yamlText).toContain('npm_config_registry="https://npm.company.internal"');
    expect(yamlText).toContain('CI_JOB_TOKEN');
    expect(yamlText).toContain('--firebase-url "$MOBSHIP_FIREBASE_URL"');
    expect(yamlText).toContain('.gradle/caches');
  });

  it('renders GitHub Actions YAML with Gradle cache, Node 22, and firebase_url output', () => {
    const config = MobshipConfigSchema.parse({
      project: { name: 'demo', type: 'flutter', platforms: ['android'] },
      ci: { provider: 'github', repository: 'kietnt98/demo' },
      environments: { dev: { firebase_groups: ['qa-test'] } },
      notifications: { telegram: { enabled: true } },
    });

    const yamlText = renderGitHubBuildWorkflow(config);
    const parsed = YAML.parse(yamlText) as Record<string, unknown>;
    expect(parsed.permissions).toEqual({ contents: 'write' });
    expect(yamlText).toContain('actions/cache@v4');
    expect(yamlText).toContain("node-version: '22'");
    expect(yamlText).toContain('needs.build-android.outputs.firebase_url');
  });
});
