import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import {
  authorizeSender,
  handleBotCommand,
  parseBotCommand,
} from '../src/bot/command-handler.js';
import { handleDiscordMessage } from '../src/bot/discord-bot.js';
import { handleTelegramUpdate } from '../src/bot/telegram-bot.js';
import { createBotWebhookServer } from '../src/bot/webhook-server.js';
import { MobshipConfigSchema } from '../src/core/config/schema.js';
import type { CIProvider } from '../src/providers/ci/types.js';

function createSampleConfig() {
  return MobshipConfigSchema.parse({
    project: { name: 'shop_demo', type: 'flutter', platforms: ['android', 'ios'] },
    ci: { provider: 'github', repository: 'kietnt98/shop-demo', default_branch: 'main' },
    environments: {
      dev: { version_suffix: '-dev', firebase_groups: ['qa-test'] },
      uat: { version_suffix: '-uat', firebase_groups: ['qa-test', 'client-uat'] },
      prod: { firebase_groups: ['stakeholders'] },
    },
    bot: {
      prefix: '!',
      allowed_user_ids: ['1001', '2002'],
      allowed_chat_ids: ['-9001', 'chan-1'],
    },
  });
}

function createMockCI(): CIProvider {
  return {
    type: 'github',
    triggerBuild: vi.fn(async (params) => ({
      provider: 'github' as const,
      triggered: true,
      pipelineUrl: `https://github.com/kietnt98/shop-demo/actions/runs/123?env=${params.env}`,
      message: 'Triggered',
    })),
    triggerRelease: vi.fn(async () => ({
      provider: 'github' as const,
      triggered: true,
      pipelineUrl: 'https://github.com/kietnt98/shop-demo/actions/runs/124',
      message: 'Triggered release',
    })),
    setSecret: vi.fn(async () => {}),
    listSecrets: vi.fn(async () => []),
    getRecentRuns: vi.fn(async () => [
      {
        id: '123',
        status: 'completed',
        conclusion: 'success',
        branch: 'main',
        url: 'https://github.com/kietnt98/shop-demo/actions/runs/123',
        createdAt: '2026-12-22T00:00:00Z',
      },
    ]),
  };
}

describe('Bot Command Parser', () => {
  it('parses Telegram /build with @bot mention and flags', () => {
    expect(
      parseBotCommand('/build@MobshipBot uat android develop --bump patch --notes "Fix login"'),
    ).toEqual({
      action: 'build',
      env: 'uat',
      platform: 'android',
      branch: 'develop',
      bump: 'patch',
      notes: 'Fix login',
    });
  });

  it('parses Discord !build, !envs, !status, !help and ignores normal chat', () => {
    expect(parseBotCommand('!build dev ios --version 2.0.0')).toEqual({
      action: 'build',
      env: 'dev',
      platform: 'ios',
      version: '2.0.0',
    });
    expect(parseBotCommand('!envs')).toEqual({ action: 'envs' });
    expect(parseBotCommand('/status')).toEqual({ action: 'status' });
    expect(parseBotCommand('/help')).toEqual({ action: 'help' });
    expect(parseBotCommand('hello team how are you?')).toBeNull();
  });
});

describe('Bot Authorization & Command Handler', () => {
  it('enforces allowed_user_ids and allowed_chat_ids', () => {
    const cfg = createSampleConfig();
    expect(authorizeSender(cfg, { userId: '1001', chatId: '-9001' }).allowed).toBe(true);
    expect(authorizeSender(cfg, { userId: '9999', chatId: '-9001' }).allowed).toBe(false);
    expect(authorizeSender(cfg, { userId: '1001', chatId: '-8888' }).allowed).toBe(false);
  });

  it('triggers CI build and handles /envs, /status, invalid env', async () => {
    const cfg = createSampleConfig();
    const ci = createMockCI();

    const buildReply = await handleBotCommand(
      {
        channel: 'telegram',
        userId: '1001',
        username: 'kietnt',
        chatId: '-9001',
        text: '/build dev android --bump minor',
      },
      cfg,
      ci,
    );
    expect(buildReply.handled).toBe(true);
    expect(buildReply.isError).toBeUndefined();
    expect(buildReply.text).toContain('Build triggered by @kietnt');
    expect(ci.triggerBuild).toHaveBeenCalledWith(
      expect.objectContaining({ env: 'dev', platform: 'android', branch: 'main', bump: 'minor' }),
    );

    const invalidReply = await handleBotCommand(
      { channel: 'telegram', userId: '1001', chatId: '-9001', text: '/build unknown' },
      cfg,
      ci,
    );
    expect(invalidReply.isError).toBe(true);
    expect(invalidReply.text).toContain('not found');

    const statusReply = await handleBotCommand(
      { channel: 'discord', userId: '2002', chatId: 'chan-1', text: '!status' },
      cfg,
      ci,
    );
    expect(statusReply.text).toContain('#123');
    expect(statusReply.text).toContain('success');
  });
});

describe('Telegram, Discord & HTTP Webhook Adapters', () => {
  it('handles Telegram update and replies via Bot API', async () => {
    const cfg = createSampleConfig();
    const ci = createMockCI();
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const reply = await handleTelegramUpdate(
      {
        update_id: 1,
        message: {
          message_id: 55,
          from: { id: 1001, username: 'kietnt' },
          chat: { id: -9001, type: 'group' },
          text: '/envs',
        },
      },
      { botToken: 'tg-token', config: cfg, ciProvider: ci, fetchImpl: mockFetch as unknown as typeof fetch },
    );

    expect(reply.handled).toBe(true);
    expect(reply.text).toContain('dev');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('handles Discord message event and ignores bot messages', async () => {
    const cfg = createSampleConfig();
    const ci = createMockCI();
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ id: '99' }), { status: 200 }));

    const ignored = await handleDiscordMessage(
      {
        id: 'm1',
        channel_id: 'chan-1',
        content: '!build dev',
        author: { id: '2002', username: 'bot', bot: true },
      },
      { botToken: 'dc-token', config: cfg, ciProvider: ci, fetchImpl: mockFetch as unknown as typeof fetch },
    );
    expect(ignored.handled).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();

    const handled = await handleDiscordMessage(
      {
        id: 'm2',
        channel_id: 'chan-1',
        content: '!build uat ios',
        author: { id: '2002', username: 'qa_lead' },
      },
      { botToken: 'dc-token', config: cfg, ciProvider: ci, fetchImpl: mockFetch as unknown as typeof fetch },
    );
    expect(handled.handled).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('serves /health and validates Telegram webhook secret token', async () => {
    const cfg = createSampleConfig();
    const ci = createMockCI();
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const server = createBotWebhookServer({
      config: cfg,
      ciProvider: ci,
      telegramBotToken: 'tg-token',
      telegramWebhookSecret: 'my-secret',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${base}/health`);
      expect(healthRes.status).toBe(200);
      expect((await healthRes.json()).ok).toBe(true);

      const unauthRes = await fetch(`${base}/webhook/telegram`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ update_id: 2 }),
      });
      expect(unauthRes.status).toBe(401);

      const okRes = await fetch(`${base}/webhook/telegram`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Bot-Api-Secret-Token': 'my-secret',
        },
        body: JSON.stringify({
          update_id: 3,
          message: {
            message_id: 10,
            from: { id: 1001, username: 'kietnt' },
            chat: { id: -9001, type: 'group' },
            text: '/build dev android',
          },
        }),
      });
      expect(okRes.status).toBe(200);
      expect((await okRes.json()).handled).toBe(true);
      expect(ci.triggerBuild).toHaveBeenCalledTimes(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
