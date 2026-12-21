import type { MobshipConfig } from '../../core/config/schema.js';
import { DiscordNotifier } from './discord.js';
import { TelegramNotifier } from './telegram.js';
import type { BuildNotificationPayload, Notifier, NotifierResult } from './types.js';

export interface DispatchOptions {
  envVars?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

export async function dispatchNotifications(
  config: MobshipConfig,
  payload: BuildNotificationPayload,
  options: DispatchOptions = {},
): Promise<NotifierResult[]> {
  const envVars = options.envVars ?? process.env;
  const notifiers: Notifier[] = [];

  if (config.notifications.telegram.enabled) {
    const botToken = envVars.TELEGRAM_BOT_TOKEN;
    const chatId = envVars.TELEGRAM_CHAT_ID;
    if (botToken && chatId) {
      notifiers.push(
        new TelegramNotifier({
          botToken,
          chatId,
          fetchImpl: options.fetchImpl,
        }),
      );
    } else {
      notifiers.push({
        channel: 'telegram',
        send: async () => ({
          channel: 'telegram',
          sent: false,
          error: 'Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID environment variable',
        }),
      });
    }
  }

  if (config.notifications.discord.enabled) {
    const webhookUrl = envVars.DISCORD_WEBHOOK_URL;
    if (webhookUrl) {
      notifiers.push(
        new DiscordNotifier({
          webhookUrl,
          username: config.notifications.discord.username,
          fetchImpl: options.fetchImpl,
        }),
      );
    } else {
      notifiers.push({
        channel: 'discord',
        send: async () => ({
          channel: 'discord',
          sent: false,
          error: 'Missing DISCORD_WEBHOOK_URL environment variable',
        }),
      });
    }
  }

  if (notifiers.length === 0) {
    return [];
  }

  return Promise.all(notifiers.map((n) => n.send(payload)));
}
