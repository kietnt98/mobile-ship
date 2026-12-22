import type { MobshipConfig } from '../../core/config/schema.js';
import type { ReviewStatusChange } from '../../core/store/review-state.js';
import type { NormalizedReviewState } from '../store/types.js';
import type { NotifierResult } from './types.js';

function stateBadge(state: NormalizedReviewState): { emoji: string; color: number; label: string } {
  switch (state) {
    case 'approved':
      return { emoji: '🟢', color: 0x22c55e, label: 'APPROVED' };
    case 'live':
      return { emoji: '🚀', color: 0x16a34a, label: 'LIVE ON STORE' };
    case 'in_review':
      return { emoji: '🟡', color: 0xeab308, label: 'IN REVIEW' };
    case 'waiting_for_review':
      return { emoji: '⏳', color: 0x3b82f6, label: 'WAITING FOR REVIEW' };
    case 'rejected':
      return { emoji: '🔴', color: 0xef4444, label: 'REJECTED' };
    case 'halted':
      return { emoji: '🛑', color: 0xdc2626, label: 'HALTED' };
    default:
      return { emoji: 'ℹ️', color: 0x64748b, label: state.toUpperCase() };
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function formatReviewTelegramHtml(projectName: string, change: ReviewStatusChange): string {
  const { snapshot, previousRawStatus } = change;
  const badge = stateBadge(snapshot.normalizedState);
  const storeName = snapshot.store === 'app-store' ? 'Apple App Store' : 'Google Play';

  const lines = [
    `${badge.emoji} <b>STORE REVIEW: ${badge.label}</b> — <b>${escapeHtml(projectName)}</b>`,
    '',
    `🏪 <b>Store:</b> ${storeName}`,
    `🏷 <b>Version:</b> <code>${escapeHtml(snapshot.versionName)}${snapshot.buildNumber ? ` (${escapeHtml(snapshot.buildNumber)})` : ''}</code>`,
  ];
  if (snapshot.track) {
    lines.push(`🛤 <b>Track:</b> <code>${escapeHtml(snapshot.track)}</code>`);
  }
  const transition = previousRawStatus
    ? `${previousRawStatus} -> ${snapshot.rawStatus}`
    : snapshot.rawStatus;
  lines.push(`📌 <b>Status:</b> <code>${escapeHtml(transition)}</code>`);
  lines.push('', `<a href="${snapshot.consoleUrl}">🔗 Open ${storeName} Console</a>`);

  return lines.join('\n');
}

export async function dispatchReviewChangeNotifications(
  config: MobshipConfig,
  changes: ReviewStatusChange[],
  options: { envVars?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {},
): Promise<NotifierResult[]> {
  const envVars = options.envVars ?? process.env;
  const fetchFn = options.fetchImpl ?? fetch;
  const results: NotifierResult[] = [];

  for (const change of changes) {
    if (config.notifications.telegram.enabled) {
      const botToken = envVars.TELEGRAM_BOT_TOKEN;
      const chatId = envVars.TELEGRAM_CHAT_ID;
      if (botToken && chatId) {
        try {
          const res = await fetchFn(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text: formatReviewTelegramHtml(config.project.name, change),
              parse_mode: 'HTML',
              disable_web_page_preview: true,
            }),
          });
          results.push(
            res.ok
              ? { channel: 'telegram', sent: true }
              : { channel: 'telegram', sent: false, error: `Telegram error (${res.status})` },
          );
        } catch (err) {
          results.push({
            channel: 'telegram',
            sent: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    if (config.notifications.discord.enabled) {
      const webhookUrl = envVars.DISCORD_WEBHOOK_URL;
      if (webhookUrl) {
        const { snapshot, previousRawStatus } = change;
        const badge = stateBadge(snapshot.normalizedState);
        const storeName = snapshot.store === 'app-store' ? 'Apple App Store' : 'Google Play';
        try {
          const res = await fetchFn(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: config.notifications.discord.username ?? 'Mobship Bot',
              embeds: [
                {
                  title: `${badge.emoji} Store Review: ${badge.label} — ${config.project.name}`,
                  color: badge.color,
                  fields: [
                    { name: 'Store', value: storeName, inline: true },
                    {
                      name: 'Version',
                      value: `\`${snapshot.versionName}${snapshot.buildNumber ? ` (${snapshot.buildNumber})` : ''}\``,
                      inline: true,
                    },
                    ...(snapshot.track
                      ? [{ name: 'Track', value: `\`${snapshot.track}\``, inline: true }]
                      : []),
                    {
                      name: 'Status',
                      value: `\`${previousRawStatus ? `${previousRawStatus} -> ${snapshot.rawStatus}` : snapshot.rawStatus}\``,
                      inline: false,
                    },
                    {
                      name: 'Console',
                      value: `[Open ${storeName} Console](${snapshot.consoleUrl})`,
                      inline: false,
                    },
                  ],
                  timestamp: new Date().toISOString(),
                },
              ],
            }),
          });
          results.push(
            res.ok
              ? { channel: 'discord', sent: true }
              : { channel: 'discord', sent: false, error: `Discord error (${res.status})` },
          );
        } catch (err) {
          results.push({
            channel: 'discord',
            sent: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
  }

  return results;
}
