import type { MobshipConfig } from '../core/config/schema.js';
import type { CIProvider } from '../providers/ci/types.js';
import { handleBotCommand, type BotIncomingContext, type BotReply } from './command-handler.js';

export interface DiscordMessageEvent {
  id: string;
  channel_id: string;
  content: string;
  author: {
    id: string;
    username: string;
    bot?: boolean;
  };
}

export interface DiscordHandlerDeps {
  botToken: string;
  config?: MobshipConfig;
  ciProvider?: CIProvider;
  customHandler?: (ctx: BotIncomingContext) => Promise<BotReply>;
  prefix?: string;
  fetchImpl?: typeof fetch;
  onLog?: (msg: string) => void;
}

export async function sendDiscordReply(
  botToken: string,
  channelId: string,
  content: string,
  replyToMessageId?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const url = `https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages`;
  const payload: Record<string, unknown> = { content };
  if (replyToMessageId) {
    payload.message_reference = { message_id: replyToMessageId };
  }

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bot ${botToken}`,
      'Content-Type': 'application/json',
      'User-Agent': 'MobshipBot (https://github.com/kietnt98/mobile-ship, 0.1.0)',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Discord sendMessage failed (${res.status}): ${body}`);
  }
}

export async function handleDiscordMessage(
  msg: DiscordMessageEvent,
  deps: DiscordHandlerDeps,
): Promise<BotReply> {
  if (!msg.content || msg.author?.bot) {
    return { handled: false, text: '' };
  }

  const ctx: BotIncomingContext = {
    channel: 'discord',
    userId: msg.author.id,
    username: msg.author.username,
    chatId: msg.channel_id,
    text: msg.content,
  };

  const reply = deps.customHandler
    ? await deps.customHandler(ctx)
    : await handleBotCommand(ctx, deps.config!, deps.ciProvider!);

  if (reply.handled && reply.text) {
    deps.onLog?.(`[discord] ${msg.author.username} (${msg.channel_id}): ${msg.content}`);
    await sendDiscordReply(
      deps.botToken,
      msg.channel_id,
      reply.text,
      msg.id,
      deps.fetchImpl ?? fetch,
    );
  }

  return reply;
}

export interface DiscordGatewayOptions extends DiscordHandlerDeps {
  signal?: AbortSignal;
  gatewayUrl?: string;
}

// Intents: GUILDS (1<<0) | GUILD_MESSAGES (1<<9) | DIRECT_MESSAGES (1<<12) | MESSAGE_CONTENT (1<<15)
const DISCORD_INTENTS = (1 << 0) | (1 << 9) | (1 << 12) | (1 << 15);

export async function startDiscordGateway(options: DiscordGatewayOptions): Promise<void> {
  const gatewayUrl = options.gatewayUrl ?? 'wss://gateway.discord.gg/?v=10&encoding=json';

  if (typeof WebSocket === 'undefined') {
    throw new Error('Global WebSocket is not available in this Node.js runtime. Use Node.js >= 22.');
  }

  const connectOnce = () =>
    new Promise<void>((resolve) => {
      if (options.signal?.aborted) {
        resolve();
        return;
      }

      const ws = new WebSocket(gatewayUrl);
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
      let lastSeq: number | null = null;

      const cleanup = () => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
      };

      const onAbort = () => {
        cleanup();
        try {
          ws.close(1000, 'Shutdown');
        } catch {
          // ignore close errors
        }
        resolve();
      };

      options.signal?.addEventListener('abort', onAbort, { once: true });

      ws.addEventListener('open', () => {
        options.onLog?.('[discord] Connected to Discord Gateway.');
      });

      ws.addEventListener('message', (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as {
            op: number;
            t?: string | null;
            s?: number | null;
            d?: Record<string, unknown>;
          };

          if (typeof payload.s === 'number') {
            lastSeq = payload.s;
          }

          // OP 10: HELLO -> start heartbeat & send IDENTIFY
          if (payload.op === 10 && payload.d) {
            const interval = Number(payload.d.heartbeat_interval ?? 41250);
            cleanup();
            heartbeatTimer = setInterval(() => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ op: 1, d: lastSeq }));
              }
            }, interval);

            ws.send(
              JSON.stringify({
                op: 2,
                d: {
                  token: options.botToken,
                  intents: DISCORD_INTENTS,
                  properties: {
                    os: process.platform,
                    browser: 'mobship',
                    device: 'mobship',
                  },
                },
              }),
            );
            return;
          }

          // OP 0: DISPATCH
          if (payload.op === 0) {
            if (payload.t === 'READY') {
              const user = (payload.d?.user as { username?: string } | undefined)?.username;
              const prefix = options.prefix ?? options.config?.bot?.prefix ?? '!';
              options.onLog?.(
                `[discord] Logged in as ${user ?? 'bot'}. Listening for ${prefix}build, ${prefix}envs, ${prefix}status, ${prefix}help...`,
              );
            } else if (payload.t === 'MESSAGE_CREATE' && payload.d) {
              const msg = payload.d as unknown as DiscordMessageEvent;
              void handleDiscordMessage(msg, options).catch((err) => {
                options.onLog?.(
                  `[discord] Error handling message: ${err instanceof Error ? err.message : String(err)}`,
                );
              });
            }
          }
        } catch (err) {
          options.onLog?.(
            `[discord] Gateway parse error: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      });

      ws.addEventListener('close', (ev) => {
        cleanup();
        options.signal?.removeEventListener('abort', onAbort);
        options.onLog?.(`[discord] Gateway closed (code ${ev.code}).`);
        resolve();
      });

      ws.addEventListener('error', () => {
        options.onLog?.('[discord] Gateway WebSocket error.');
      });
    });

  while (!options.signal?.aborted) {
    await connectOnce();
    if (options.signal?.aborted) break;
    options.onLog?.('[discord] Reconnecting in 5s...');
    await new Promise((r) => setTimeout(r, 5000));
  }
}
