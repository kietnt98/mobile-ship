import * as p from '@clack/prompts';
import pc from 'picocolors';
import type { BotIncomingContext, BotReply } from '../../bot/command-handler.js';
import { startDiscordGateway } from '../../bot/discord-bot.js';
import {
  handleMultiProjectBotCommand,
  loadMultiProjectBotConfig,
  type BotProjectEntry,
} from '../../bot/multi-project.js';
import { startTelegramPolling } from '../../bot/telegram-bot.js';
import { createBotWebhookServer } from '../../bot/webhook-server.js';
import { resolveProviderToken } from '../../core/auth/store.js';
import { loadConfig } from '../../core/config/loader.js';
import { createCIProvider } from '../../providers/ci/factory.js';
import { GitHubProvider } from '../../providers/ci/github.js';
import { GitLabProvider } from '../../providers/ci/gitlab.js';
import type { CIProvider } from '../../providers/ci/types.js';
import { generateBotDeployFiles, type BotDeployTarget } from '../../templates/bot-deploy.js';

function createProviderForEntry(entry: BotProjectEntry): CIProvider {
  const { token } = resolveProviderToken(entry.provider, entry.host);
  if (!token) {
    throw new Error(
      `No ${entry.provider} token found for ${entry.repository}. Run "mobship auth login" or set ${entry.provider === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'}.`,
    );
  }
  return entry.provider === 'github'
    ? new GitHubProvider({ repository: entry.repository, token, host: entry.host })
    : new GitLabProvider({ repository: entry.repository, token, host: entry.host });
}

export interface BotStartOptions {
  telegramOnly?: boolean;
  discordOnly?: boolean;
  configFile?: string;
  cwd?: string;
}

export async function runBotStartCommand(options: BotStartOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const telegramToken = process.env.TELEGRAM_BOT_TOKEN;
  const discordToken = process.env.DISCORD_BOT_TOKEN;

  let customHandler: ((ctx: BotIncomingContext) => Promise<BotReply>) | undefined;
  let singleConfig;
  let singleProvider;
  let title = '';
  let prefix = '!';
  let telegramEnabled = true;
  let discordEnabled = true;

  if (options.configFile) {
    const multiCfg = loadMultiProjectBotConfig(options.configFile);
    const providerCache = new Map<string, CIProvider>();
    customHandler = (ctx) =>
      handleMultiProjectBotCommand(ctx, multiCfg, (name, entry) => {
        if (!providerCache.has(name)) {
          providerCache.set(name, createProviderForEntry(entry));
        }
        return providerCache.get(name)!;
      });
    title = `Multi-Project (${Object.keys(multiCfg.projects).join(', ')})`;
    prefix = multiCfg.prefix;
  } else {
    singleConfig = loadConfig(cwd);
    const { token } = resolveProviderToken(singleConfig.ci.provider, singleConfig.ci.host);
    if (!token) {
      throw new Error(
        `No ${singleConfig.ci.provider} token found. Run "mobship auth login" or set ${singleConfig.ci.provider === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'} first.`,
      );
    }
    singleProvider = createCIProvider(singleConfig, token);
    title = `${singleConfig.project.name} (${singleConfig.ci.repository})`;
    prefix = singleConfig.bot?.prefix ?? '!';
    telegramEnabled = singleConfig.bot?.telegram?.enabled ?? true;
    discordEnabled = singleConfig.bot?.discord?.enabled ?? true;
  }

  const enableTelegram = !options.discordOnly && telegramEnabled && Boolean(telegramToken);
  const enableDiscord = !options.telegramOnly && discordEnabled && Boolean(discordToken);

  if (!enableTelegram && !enableDiscord) {
    throw new Error(
      'No bot token found. Set TELEGRAM_BOT_TOKEN (for Telegram) and/or DISCORD_BOT_TOKEN (for Discord) in your environment.',
    );
  }

  const controller = new AbortController();
  const onStop = () => {
    console.log(pc.yellow('\nShutting down Mobship Bot...'));
    controller.abort();
  };
  process.once('SIGINT', onStop);
  process.once('SIGTERM', onStop);

  console.log(pc.bold(`\n🤖 Mobship ChatOps Bot — ${title}`));
  console.log(pc.dim('  Press Ctrl+C to stop.\n'));

  const tasks: Promise<void>[] = [];
  const onLog = (msg: string) => console.log(`${pc.dim(new Date().toISOString())} ${msg}`);

  if (enableTelegram && telegramToken) {
    tasks.push(
      startTelegramPolling({
        botToken: telegramToken,
        config: singleConfig,
        ciProvider: singleProvider,
        customHandler,
        signal: controller.signal,
        onLog,
      }),
    );
  }

  if (enableDiscord && discordToken) {
    tasks.push(
      startDiscordGateway({
        botToken: discordToken,
        config: singleConfig,
        ciProvider: singleProvider,
        customHandler,
        prefix,
        signal: controller.signal,
        onLog,
      }),
    );
  }

  await Promise.all(tasks);
}

export interface BotWebhookOptions {
  port?: number;
  host?: string;
  configFile?: string;
  cwd?: string;
}

export async function runBotWebhookCommand(options: BotWebhookOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const port = options.port ?? Number(process.env.PORT ?? 3000);
  const host = options.host ?? '0.0.0.0';
  const onLog = (msg: string) => console.log(`${pc.dim(new Date().toISOString())} ${msg}`);

  let customHandler: ((ctx: BotIncomingContext) => Promise<BotReply>) | undefined;
  let singleConfig;
  let singleProvider;
  let projectLabel = '';

  if (options.configFile) {
    const multiCfg = loadMultiProjectBotConfig(options.configFile);
    const providerCache = new Map<string, CIProvider>();
    customHandler = (ctx) =>
      handleMultiProjectBotCommand(ctx, multiCfg, (name, entry) => {
        if (!providerCache.has(name)) {
          providerCache.set(name, createProviderForEntry(entry));
        }
        return providerCache.get(name)!;
      });
    projectLabel = `multi-project (${Object.keys(multiCfg.projects).length} projects)`;
  } else {
    singleConfig = loadConfig(cwd);
    const { token } = resolveProviderToken(singleConfig.ci.provider, singleConfig.ci.host);
    if (!token) {
      throw new Error(
        `No ${singleConfig.ci.provider} token found. Run "mobship auth login" or set ${singleConfig.ci.provider === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'} first.`,
      );
    }
    singleProvider = createCIProvider(singleConfig, token);
    projectLabel = singleConfig.project.name;
  }

  const server = createBotWebhookServer({
    config: singleConfig,
    ciProvider: singleProvider,
    customHandler,
    projectLabel,
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
    telegramWebhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET,
    discordBotToken: process.env.DISCORD_BOT_TOKEN,
    webhookSecret: process.env.MOBSHIP_WEBHOOK_SECRET,
    onLog,
  });

  await new Promise<void>((resolve) => {
    server.listen(port, host, () => {
      console.log(pc.bold(`\n🌐 Mobship Bot Webhook Server — ${projectLabel}`));
      console.log(`  Listening : ${pc.cyan(`http://${host}:${port}`)}`);
      console.log(`  Health    : ${pc.dim(`GET  /health`)}`);
      console.log(`  Telegram  : ${pc.dim(`POST /webhook/telegram`)}`);
      console.log(`  Discord   : ${pc.dim(`POST /webhook/discord`)}`);
      console.log(pc.dim('\n  Press Ctrl+C to stop.\n'));
      resolve();
    });
  });

  await new Promise<void>((resolve) => {
    const shutdown = () => {
      console.log(pc.yellow('\nStopping Mobship Webhook Server...'));
      server.close(() => resolve());
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
}

export async function runBotInitCommand(options: {
  target?: BotDeployTarget;
  cwd?: string;
} = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);

  let target = options.target;
  if (!target) {
    const selected = await p.select<BotDeployTarget>({
      message: 'Choose 24/7 deployment target for your ChatOps Bot:',
      options: [
        {
          value: 'cloudflare',
          label: 'Cloudflare Workers (Free Tier 24/7 — no VPS needed)',
        },
        {
          value: 'docker',
          label: 'Docker + docker-compose (for VPS / company server / GitLab Enterprise)',
        },
        {
          value: 'both',
          label: 'Both Cloudflare Workers & Docker',
        },
      ],
    });
    if (p.isCancel(selected)) {
      p.cancel('Cancelled.');
      process.exit(0);
    }
    target = selected;
  }

  const files = generateBotDeployFiles({ target, config, cwd });
  console.log(pc.green('\n✔ Generated 24/7 ChatOps Bot deployment files:'));
  for (const f of files) {
    console.log(`  - ${pc.cyan(f.relativePath)}`);
  }

  if (target === 'cloudflare' || target === 'both') {
    console.log(
      `\n  Cloudflare Workers: see ${pc.underline('.mobship/bot-cloudflare/README.md')} (run ${pc.cyan('npx wrangler deploy')})`,
    );
  }
  if (target === 'docker' || target === 'both') {
    console.log(
      `  Docker Compose    : copy ${pc.cyan('.mobship/bot-docker/.env.example')} to ${pc.cyan('.env')} and run ${pc.cyan('docker compose -f .mobship/bot-docker/docker-compose.yml up -d')}`,
    );
  }
  console.log('');
}
