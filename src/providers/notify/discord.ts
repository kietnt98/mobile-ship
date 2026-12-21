import type { BuildNotificationPayload, Notifier, NotifierResult } from './types.js';

export interface DiscordNotifierConfig {
  webhookUrl: string;
  username?: string;
  fetchImpl?: typeof fetch;
}

export function buildDiscordPayload(
  payload: BuildNotificationPayload,
  username = 'Mobship Bot',
): Record<string, unknown> {
  const color =
    payload.status === 'success'
      ? 0x22c55e // green
      : payload.status === 'failure'
        ? 0xef4444 // red
        : 0x3b82f6; // blue

  const titlePrefix =
    payload.status === 'success'
      ? '✅ Build Success'
      : payload.status === 'failure'
        ? '❌ Build Failed'
        : '🚀 Build Started';

  const fields: Array<{ name: string; value: string; inline: boolean }> = [
    { name: 'Environment', value: `\`${payload.env}\``, inline: true },
    { name: 'Platform', value: `\`${payload.platform}\``, inline: true },
    {
      name: 'Version',
      value: `\`${payload.versionName} (${payload.buildNumber})\``,
      inline: true,
    },
  ];

  if (payload.branch) {
    const commitSuffix = payload.commitSha ? ` (\`${payload.commitSha}\`)` : '';
    fields.push({ name: 'Branch', value: `\`${payload.branch}\`${commitSuffix}`, inline: true });
  }

  if (payload.firebaseUrl) {
    fields.push({
      name: 'Download',
      value: `[Firebase App Distribution](${payload.firebaseUrl})`,
      inline: true,
    });
  }

  if (payload.pipelineUrl) {
    fields.push({
      name: 'Pipeline',
      value: `[View CI Run](${payload.pipelineUrl})`,
      inline: true,
    });
  }

  let description = '';
  if (payload.releaseNotes?.trim()) {
    const notes =
      payload.releaseNotes.length > 3500
        ? `${payload.releaseNotes.slice(0, 3497)}...`
        : payload.releaseNotes;
    description = `**Release Notes**\n${notes}`;
  }
  if (payload.errorMessage) {
    description += `${description ? '\n\n' : ''}**Error**\n\`\`\`\n${payload.errorMessage}\n\`\`\``;
  }

  return {
    username,
    embeds: [
      {
        title: `${titlePrefix} — ${payload.projectName}`,
        description: description || undefined,
        color,
        fields,
        timestamp: new Date().toISOString(),
        footer: { text: 'Mobship Mobile CI/CD' },
      },
    ],
  };
}

export class DiscordNotifier implements Notifier {
  readonly channel = 'discord' as const;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly config: DiscordNotifierConfig) {
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  async send(payload: BuildNotificationPayload): Promise<NotifierResult> {
    const body = buildDiscordPayload(payload, this.config.username);

    try {
      const res = await this.fetchFn(this.config.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return {
          channel: 'discord',
          sent: false,
          error: `Discord Webhook error (${res.status}): ${text}`,
        };
      }

      return { channel: 'discord', sent: true };
    } catch (err) {
      return {
        channel: 'discord',
        sent: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
