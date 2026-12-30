import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  handleMultiProjectBotCommand,
  MultiProjectBotConfigSchema,
} from '../src/bot/multi-project.js';
import { MobshipConfigSchema } from '../src/core/config/schema.js';
import type { CIProvider } from '../src/providers/ci/types.js';
import { generateBotDeployFiles } from '../src/templates/bot-deploy.js';

const tempDirs: string[] = [];
function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mobship-bot-deploy-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Multi-Project Bot Handler', () => {
  const multiConfig = MultiProjectBotConfigSchema.parse({
    prefix: '!',
    allowed_user_ids: ['1001'],
    allowed_chat_ids: ['-9001'],
    projects: {
      'shop-app': {
        provider: 'github',
        repository: 'org/shop-app',
        default_branch: 'main',
        platforms: ['android', 'ios'],
        environments: ['dev', 'uat', 'prod'],
      },
      'driver-app': {
        provider: 'gitlab',
        host: 'https://git.company.com',
        repository: 'mobile/driver-app',
        default_branch: 'develop',
        platforms: ['android'],
        environments: ['dev', 'prod'],
      },
    },
  });

  function mockProvider(repo: string): CIProvider {
    return {
      type: 'github',
      triggerBuild: vi.fn(async (p) => ({
        provider: 'github' as const,
        triggered: true,
        pipelineUrl: `https://ci.example/${repo}/${p.env}`,
        message: 'ok',
      })),
      triggerRelease: vi.fn(async () => ({
        provider: 'github' as const,
        triggered: true,
        pipelineUrl: `https://ci.example/${repo}/release`,
        message: 'ok',
      })),
      setSecret: vi.fn(async () => {}),
      listSecrets: vi.fn(async () => []),
      getRecentRuns: vi.fn(async () => [
        {
          id: '42',
          status: 'success',
          branch: 'develop',
          url: `https://ci.example/${repo}/42`,
          createdAt: '2026-12-22T00:00:00Z',
        },
      ]),
    };
  }

  it('lists projects, triggers build for a specific project, and blocks unauthorized users', async () => {
    const providers = new Map<string, CIProvider>();
    const getProvider = (name: string, entry: { repository: string }) => {
      if (!providers.has(name)) providers.set(name, mockProvider(entry.repository));
      return providers.get(name)!;
    };

    const listReply = await handleMultiProjectBotCommand(
      { channel: 'telegram', userId: '1001', chatId: '-9001', text: '/projects' },
      multiConfig,
      getProvider,
    );
    expect(listReply.handled).toBe(true);
    expect(listReply.text).toContain('shop-app');
    expect(listReply.text).toContain('driver-app');

    const buildReply = await handleMultiProjectBotCommand(
      {
        channel: 'telegram',
        userId: '1001',
        username: 'kietnt',
        chatId: '-9001',
        text: '/build driver-app dev --bump patch',
      },
      multiConfig,
      getProvider,
    );
    expect(buildReply.isError).toBeUndefined();
    expect(buildReply.text).toContain('driver-app');
    expect(providers.get('driver-app')!.triggerBuild).toHaveBeenCalledWith(
      expect.objectContaining({
        env: 'dev',
        platform: 'android',
        branch: 'develop',
        bump: 'patch',
      }),
    );

    const denied = await handleMultiProjectBotCommand(
      { channel: 'telegram', userId: '9999', chatId: '-9001', text: '/build shop-app dev' },
      multiConfig,
      getProvider,
    );
    expect(denied.isError).toBe(true);
    expect(denied.text).toContain('Unauthorized');
  });
});

describe('24/7 Bot Deploy Templates (Cloudflare Workers & Docker)', () => {
  it('generates valid Cloudflare Worker and Docker Compose files', () => {
    const dir = createTempDir();
    const config = MobshipConfigSchema.parse({
      project: { name: 'shop_demo', type: 'flutter', platforms: ['android'] },
      ci: { provider: 'github', repository: 'kietnt98/shop-demo' },
      environments: { dev: { firebase_groups: ['qa-test'] }, prod: {} },
      bot: { allowed_user_ids: ['1001'], allowed_chat_ids: ['-9001'] },
    });

    const files = generateBotDeployFiles({ target: 'both', config, cwd: dir });
    expect(files.length).toBe(6);

    const workerPath = path.join(dir, '.mobship/bot-cloudflare/worker.js');
    const wranglerPath = path.join(dir, '.mobship/bot-cloudflare/wrangler.toml');
    const composePath = path.join(dir, '.mobship/bot-docker/docker-compose.yml');

    expect(fs.existsSync(workerPath)).toBe(true);
    expect(fs.readFileSync(wranglerPath, 'utf-8')).toContain('MOBSHIP_PROJECTS_JSON');
    expect(fs.readFileSync(workerPath, 'utf-8')).toContain('/webhook/telegram');

    const parsedCompose = YAML.parse(fs.readFileSync(composePath, 'utf-8')) as Record<string, unknown>;
    expect(parsedCompose.services).toBeDefined();
  });
});
