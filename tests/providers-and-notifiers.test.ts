import nacl from 'tweetnacl';
import sealedbox from 'tweetnacl-sealedbox-js';
import { describe, expect, it, vi } from 'vitest';
import { MobshipConfigSchema } from '../src/core/config/schema.js';
import { GitHubProvider } from '../src/providers/ci/github.js';
import { GitLabProvider } from '../src/providers/ci/gitlab.js';
import { DiscordNotifier, buildDiscordPayload } from '../src/providers/notify/discord.js';
import { dispatchNotifications } from '../src/providers/notify/dispatcher.js';
import { TelegramNotifier, formatTelegramMessage } from '../src/providers/notify/telegram.js';

describe('GitHubProvider', () => {
  it('triggers workflow_dispatch with dynamic env & version inputs', async () => {
    const mockFetch = vi.fn(async () => new Response(null, { status: 204 }));
    const gh = new GitHubProvider({
      repository: 'org/mobile',
      token: 'ghp_test',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const res = await gh.triggerBuild({
      branch: 'develop',
      env: 'uat',
      platform: 'all',
      version: '2.0.0',
      buildNumber: '99',
    });

    expect(res.triggered).toBe(true);
    expect(res.pipelineUrl).toContain('github.com/org/mobile/actions/workflows/mobship-build.yml');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      ref: 'develop',
      inputs: {
        env: 'uat',
        platform: 'all',
        version: '2.0.0',
        build_number: '99',
      },
    });
  });

  it('encrypts secrets with libsodium sealed box compatible keypair', async () => {
    const keypair = nacl.box.keyPair();
    const publicKeyB64 = Buffer.from(keypair.publicKey).toString('base64');
    let uploadedEncrypted = '';

    const mockFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/public-key')) {
        return new Response(JSON.stringify({ key_id: 'key-123', key: publicKeyB64 }), {
          status: 200,
        });
      }
      const body = JSON.parse(String(init?.body)) as { encrypted_value: string; key_id: string };
      uploadedEncrypted = body.encrypted_value;
      return new Response(null, { status: 204 });
    });

    const gh = new GitHubProvider({
      repository: 'org/mobile',
      token: 'ghp_test',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await gh.setSecret('TELEGRAM_BOT_TOKEN', '123456:ABC-DEF');
    expect(uploadedEncrypted).toBeTruthy();

    const decrypted = sealedbox.open(
      new Uint8Array(Buffer.from(uploadedEncrypted, 'base64')),
      keypair.publicKey,
      keypair.secretKey,
    );
    expect(Buffer.from(decrypted!).toString('utf-8')).toBe('123456:ABC-DEF');
  });
});

describe('GitLabProvider', () => {
  it('triggers pipeline and creates missing variables on 404', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const mockFetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET' });
      if (url.endsWith('/pipeline')) {
        return new Response(
          JSON.stringify({ id: 777, web_url: 'https://gitlab.com/org/app/-/pipelines/777' }),
          { status: 201 },
        );
      }
      if (init?.method === 'PUT') {
        return new Response('Not found', { status: 404 });
      }
      return new Response(JSON.stringify({ key: 'DISCORD_WEBHOOK_URL' }), { status: 201 });
    });

    const gl = new GitLabProvider({
      repository: 'org/app',
      token: 'glpat_test',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const res = await gl.triggerBuild({ branch: 'main', env: 'qa', platform: 'android' });
    expect(res.pipelineId).toBe('777');

    await gl.setSecret('DISCORD_WEBHOOK_URL', 'https://discord.com/api/webhooks/123/abc');
    expect(calls.some((c) => c.method === 'PUT')).toBe(true);
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/variables'))).toBe(true);
  });
});

describe('Telegram & Discord Notifiers', () => {
  const samplePayload = {
    projectName: 'SuperApp',
    env: 'uat',
    platform: 'android, ios',
    versionName: '1.5.0-uat',
    buildNumber: '42',
    status: 'success' as const,
    branch: 'release/1.5',
    commitSha: 'abc1234',
    releaseNotes: '- Added dark mode\n- Fixed login crash',
    pipelineUrl: 'https://github.com/org/app/actions/runs/1',
  };

  it('formats Telegram HTML safely and sends message', async () => {
    const html = formatTelegramMessage(samplePayload);
    expect(html).toContain('BUILD SUCCESS');
    expect(html).toContain('SuperApp');
    expect(html).toContain('1.5.0-uat (42)');

    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const tg = new TelegramNotifier({
      botToken: 'bot-token',
      chatId: '-10012345',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const res = await tg.send(samplePayload);
    expect(res).toEqual({ channel: 'telegram', sent: true });
  });

  it('builds Discord rich embed and dispatches across enabled channels', async () => {
    const embed = buildDiscordPayload(samplePayload);
    expect(embed.username).toBe('Mobship Bot');
    expect(Array.isArray(embed.embeds)).toBe(true);

    const mockFetch = vi.fn(async () => new Response(null, { status: 204 }));
    const discord = new DiscordNotifier({
      webhookUrl: 'https://discord.com/api/webhooks/1/2',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(await discord.send(samplePayload)).toEqual({ channel: 'discord', sent: true });

    const config = MobshipConfigSchema.parse({
      project: { name: 'SuperApp', type: 'flutter', platforms: ['android'] },
      ci: { provider: 'github', repository: 'org/app' },
      environments: { uat: {} },
      notifications: {
        telegram: { enabled: true },
        discord: { enabled: true },
      },
    });

    const results = await dispatchNotifications(config, samplePayload, {
      envVars: {
        TELEGRAM_BOT_TOKEN: 'tok',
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
