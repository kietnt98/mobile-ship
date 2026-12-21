import type { BuildNotificationPayload, Notifier, NotifierResult } from './types.js';

export interface TelegramNotifierConfig {
  botToken: string;
  chatId: string;
  fetchImpl?: typeof fetch;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatTelegramMessage(payload: BuildNotificationPayload): string {
  const statusBadge =
    payload.status === 'success'
      ? '✅ <b>BUILD SUCCESS</b>'
      : payload.status === 'failure'
        ? '❌ <b>BUILD FAILED</b>'
        : '🚀 <b>BUILD STARTED</b>';

  const lines: string[] = [
    `${statusBadge} — <b>${escapeHtml(payload.projectName)}</b>`,
    '',
    `🌍 <b>Env:</b> <code>${escapeHtml(payload.env)}</code>`,
    `📱 <b>Platform:</b> <code>${escapeHtml(payload.platform)}</code>`,
    `🏷 <b>Version:</b> <code>${escapeHtml(payload.versionName)} (${escapeHtml(payload.buildNumber)})</code>`,
  ];

  if (payload.branch) {
    const commitSuffix = payload.commitSha ? ` @ ${payload.commitSha}` : '';
    lines.push(`🌿 <b>Branch:</b> <code>${escapeHtml(payload.branch + commitSuffix)}</code>`);
  }

  if (payload.releaseNotes?.trim()) {
    const truncated =
      payload.releaseNotes.length > 2000
        ? `${payload.releaseNotes.slice(0, 1997)}...`
        : payload.releaseNotes;
    lines.push('', '📋 <b>Release Notes:</b>', `<pre>${escapeHtml(truncated)}</pre>`);
  }

  if (payload.errorMessage) {
    lines.push('', `⚠️ <b>Error:</b> ${escapeHtml(payload.errorMessage)}`);
  }

  const links: string[] = [];
  if (payload.firebaseUrl) {
    links.push(`<a href="${payload.firebaseUrl}">🔥 Firebase App Distribution</a>`);
  }
  if (payload.pipelineUrl) {
    links.push(`<a href="${payload.pipelineUrl}">🔗 CI Pipeline</a>`);
  }
  if (links.length > 0) {
    lines.push('', links.join('  |  '));
  }

  return lines.join('\n');
}

export class TelegramNotifier implements Notifier {
  readonly channel = 'telegram' as const;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly config: TelegramNotifierConfig) {
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  async send(payload: BuildNotificationPayload): Promise<NotifierResult> {
    const url = `https://api.telegram.org/bot${this.config.botToken}/sendMessage`;
    const text = formatTelegramMessage(payload);

    try {
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.config.chatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        return {
          channel: 'telegram',
          sent: false,
          error: `Telegram API error (${res.status}): ${body}`,
        };
      }

      return { channel: 'telegram', sent: true };
    } catch (err) {
      return {
        channel: 'telegram',
        sent: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
