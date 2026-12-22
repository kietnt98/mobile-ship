import http from 'node:http';
import type { MobshipConfig } from '../core/config/schema.js';
import type { CIProvider } from '../providers/ci/types.js';
import { handleBotCommand, type BotIncomingContext, type BotReply } from './command-handler.js';
import { sendDiscordReply } from './discord-bot.js';
import { handleTelegramUpdate, type TelegramUpdate } from './telegram-bot.js';

export interface BotWebhookServerOptions {
  config?: MobshipConfig;
  ciProvider?: CIProvider;
  customHandler?: (ctx: BotIncomingContext) => Promise<BotReply>;
  projectLabel?: string;
  telegramBotToken?: string;
  telegramWebhookSecret?: string;
  discordBotToken?: string;
  webhookSecret?: string;
  fetchImpl?: typeof fetch;
  onLog?: (msg: string) => void;
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: Record<string, unknown>): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

export function createBotWebhookServer(options: BotWebhookServerOptions): http.Server {
  return http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const urlPath = (req.url ?? '/').split('?')[0];

    try {
      if (method === 'GET' && urlPath === '/health') {
        sendJson(res, 200, {
          ok: true,
          project: options.projectLabel ?? options.config?.project.name ?? 'multi-project',
          provider: options.config?.ci.provider ?? 'multi',
          repository: options.config?.ci.repository ?? 'multi',
        });
        return;
      }

      if (method === 'POST' && urlPath === '/webhook/telegram') {
        if (options.telegramWebhookSecret) {
          const headerSecret = req.headers['x-telegram-bot-api-secret-token'];
          if (headerSecret !== options.telegramWebhookSecret) {
            sendJson(res, 401, { ok: false, error: 'Invalid Telegram webhook secret token' });
            return;
          }
        }

        if (!options.telegramBotToken) {
          sendJson(res, 503, { ok: false, error: 'TELEGRAM_BOT_TOKEN is not configured' });
          return;
        }

        const update = (await readJsonBody(req)) as unknown as TelegramUpdate;
        const reply = await handleTelegramUpdate(update, {
          botToken: options.telegramBotToken,
          config: options.config,
          ciProvider: options.ciProvider,
          customHandler: options.customHandler,
          fetchImpl: options.fetchImpl,
          onLog: options.onLog,
        });

        sendJson(res, 200, { ok: true, handled: reply.handled });
        return;
      }

      if (method === 'POST' && urlPath === '/webhook/discord') {
        if (options.webhookSecret) {
          const headerSecret = req.headers['x-mobship-secret'];
          if (headerSecret !== options.webhookSecret) {
            sendJson(res, 401, { ok: false, error: 'Invalid webhook secret' });
            return;
          }
        }

        const body = await readJsonBody(req);
        const text = String(body.content ?? body.text ?? '');
        const userId = String(body.user_id ?? body.userId ?? '');
        const chatId = String(body.channel_id ?? body.chatId ?? '');
        const username = body.username ? String(body.username) : undefined;
        const messageId = body.message_id ? String(body.message_id) : undefined;

        const ctx: BotIncomingContext = {
          channel: 'discord',
          userId,
          username,
          chatId,
          text,
        };
        const reply = options.customHandler
          ? await options.customHandler(ctx)
          : await handleBotCommand(ctx, options.config!, options.ciProvider!);

        if (reply.handled && reply.text && options.discordBotToken && chatId) {
          await sendDiscordReply(
            options.discordBotToken,
            chatId,
            reply.text,
            messageId,
            options.fetchImpl ?? fetch,
          );
        }

        sendJson(res, 200, { ok: true, handled: reply.handled, reply: reply.text });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Not Found' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      options.onLog?.(`[webhook] Error handling ${method} ${urlPath}: ${msg}`);
      sendJson(res, 500, { ok: false, error: msg });
    }
  });
}
