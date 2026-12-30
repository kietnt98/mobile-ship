import type { MobshipConfig } from '../core/config/schema.js';
import type { CIProvider } from '../providers/ci/types.js';
import { handleBotCommand, type BotIncomingContext, type BotReply } from './command-handler.js';

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: {
      id: number;
      is_bot?: boolean;
      username?: string;
      first_name?: string;
    };
    chat: {
      id: number;
      type: string;
    };
    text?: string;
  };
}

export interface TelegramHandlerDeps {
  botToken: string;
  config?: MobshipConfig;
  ciProvider?: CIProvider;
  customHandler?: (ctx: BotIncomingContext) => Promise<BotReply>;
  fetchImpl?: typeof fetch;
  onLog?: (msg: string) => void;
}

export async function sendTelegramReply(
  botToken: string,
  chatId: string | number,
  text: string,
  replyToMessageId?: number,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      reply_to_message_id: replyToMessageId,
      disable_web_page_preview: true,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Telegram sendMessage failed (${res.status}): ${body}`);
  }
}

export async function handleTelegramUpdate(
  update: TelegramUpdate,
  deps: TelegramHandlerDeps,
): Promise<BotReply> {
  const msg = update.message;
  if (!msg?.text || msg.from?.is_bot) {
    return { handled: false, text: '' };
  }

  const userId = String(msg.from?.id ?? '');
  const chatId = String(msg.chat.id);
  const username = msg.from?.username ?? msg.from?.first_name;

  const ctx: BotIncomingContext = {
    channel: 'telegram',
    userId,
    username,
    chatId,
    text: msg.text,
  };

  const reply = deps.customHandler
    ? await deps.customHandler(ctx)
    : await handleBotCommand(ctx, deps.config!, deps.ciProvider!);

  if (reply.handled && reply.text) {
    deps.onLog?.(`[telegram] ${username ?? userId} (${chatId}): ${msg.text}`);
    await sendTelegramReply(
      deps.botToken,
      chatId,
      reply.text,
      msg.message_id,
      deps.fetchImpl ?? fetch,
    );
  }

  return reply;
}

export interface TelegramPollingOptions extends TelegramHandlerDeps {
  signal?: AbortSignal;
  pollTimeoutSec?: number;
}

export async function startTelegramPolling(options: TelegramPollingOptions): Promise<void> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeout = options.pollTimeoutSec ?? 25;
  let offset = 0;

  options.onLog?.('[telegram] Bot long-polling started. Listening for /build, /envs, /status, /help...');

  while (!options.signal?.aborted) {
    try {
      const url = `https://api.telegram.org/bot${options.botToken}/getUpdates?timeout=${timeout}&offset=${offset}`;
      const res = await fetchFn(url, { signal: options.signal });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        options.onLog?.(`[telegram] getUpdates error (${res.status}): ${body}`);
        await delay(3000, options.signal);
        continue;
      }

      const data = (await res.json()) as { ok: boolean; result?: TelegramUpdate[] };
      for (const update of data.result ?? []) {
        offset = Math.max(offset, update.update_id + 1);
        try {
          await handleTelegramUpdate(update, options);
        } catch (err) {
          options.onLog?.(
            `[telegram] Error handling update #${update.update_id}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    } catch (err) {
      if (options.signal?.aborted) break;
      options.onLog?.(
        `[telegram] Polling error: ${err instanceof Error ? err.message : String(err)}`,
      );
      await delay(3000, options.signal);
    }
  }
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
