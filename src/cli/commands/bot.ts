import pc from 'picocolors';
import { startDiscordGateway } from '../../bot/discord-bot.js';
import { startTelegramPolling } from '../../bot/telegram-bot.js';
import { createBotWebhookServer } from '../../bot/webhook-server.js';
import { resolveProviderToken } from '../../core/auth/store.js';
import { loadConfig } from '../../core/config/loader.js';
import { createCIProvider } from '../../providers/ci/factory.js';

export interface BotStartOptions {
  telegramOnly?: boolean;
  discordOnly?: boolean;
  cwd?: string;
}

export async function runBotStartCommand(options: BotStartOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);
  const { token } = resolveProviderToken(config.ci.provider, config.ci.host);

  if (!token) {
    throw new Error(
      `No ${config.ci.provider} token found. Run "mobship auth login" or set ${config.ci.provider === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'} first.`,
    );
  }

  const ciProvider = createCIProvider(config, token);
  const telegramToken = process.env.TELEGRAM_BOT_TOKEN;
  const discordToken = process.env.DISCORD_BOT_TOKEN;

  const enableTelegram =
    !options.discordOnly && (config.bot?.telegram?.enabled ?? true) && Boolean(telegramToken);
  const enableDiscord =
    !options.telegramOnly && (config.bot?.discord?.enabled ?? true) && Boolean(discordToken);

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

  console.log(pc.bold(`\n🤖 Mobship ChatOps Bot — ${config.project.name} (${config.ci.repository})`));
  if (config.bot?.allowed_user_ids?.length) {
    console.log(pc.dim(`  Allowed user IDs: ${config.bot.allowed_user_ids.join(', ')}`));
  }
  if (config.bot?.allowed_chat_ids?.length) {
    console.log(pc.dim(`  Allowed chat IDs: ${config.bot.allowed_chat_ids.join(', ')}`));
  }
  console.log(pc.dim('  Press Ctrl+C to stop.\n'));

  const tasks: Promise<void>[] = [];
  const onLog = (msg: string) => console.log(`${pc.dim(new Date().toISOString())} ${msg}`);

  if (enableTelegram && telegramToken) {
    tasks.push(
      startTelegramPolling({
        botToken: telegramToken,
        config,
        ciProvider,
        signal: controller.signal,
        onLog,
      }),
    );
  }

  if (enableDiscord && discordToken) {
    tasks.push(
      startDiscordGateway({
        botToken: discordToken,
        config,
        ciProvider,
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
  cwd?: string;
}

export async function runBotWebhookCommand(options: BotWebhookOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);
  const { token } = resolveProviderToken(config.ci.provider, config.ci.host);

  if (!token) {
    throw new Error(
      `No ${config.ci.provider} token found. Run "mobship auth login" or set ${config.ci.provider === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'} first.`,
    );
  }

  const ciProvider = createCIProvider(config, token);
  const port = options.port ?? Number(process.env.PORT ?? 3000);
  const host = options.host ?? '0.0.0.0';

  const onLog = (msg: string) => console.log(`${pc.dim(new Date().toISOString())} ${msg}`);

  const server = createBotWebhookServer({
    config,
    ciProvider,
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
    telegramWebhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET,
    discordBotToken: process.env.DISCORD_BOT_TOKEN,
    webhookSecret: process.env.MOBSHIP_WEBHOOK_SECRET,
    onLog,
  });

  await new Promise<void>((resolve) => {
    server.listen(port, host, () => {
      console.log(pc.bold(`\n🌐 Mobship Bot Webhook Server — ${config.project.name}`));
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
