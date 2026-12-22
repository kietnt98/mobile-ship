import type { MobshipConfig } from '../core/config/schema.js';
import type { SemverBump } from '../core/versioning/resolver.js';
import type { CIProvider } from '../providers/ci/types.js';

export type BotCommandAction = 'build' | 'envs' | 'status' | 'help';

export interface ParsedBotCommand {
  action: BotCommandAction;
  env?: string;
  platform?: 'android' | 'ios' | 'all';
  branch?: string;
  version?: string;
  buildNumber?: string;
  bump?: SemverBump;
  notes?: string;
}

export interface BotIncomingContext {
  channel: 'telegram' | 'discord';
  userId: string;
  username?: string;
  chatId: string;
  text: string;
}

export interface BotReply {
  handled: boolean;
  text: string;
  isError?: boolean;
}

function tokenizeArgs(input: string): string[] {
  const tokens: string[] = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(input)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

export function parseBotCommand(text: string, discordPrefix = '!'): ParsedBotCommand | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const tokens = tokenizeArgs(trimmed);
  if (tokens.length === 0) return null;

  let rawCmd = tokens[0];
  let matched = false;

  // Telegram style: /build or /build@MyBotName
  if (rawCmd.startsWith('/')) {
    rawCmd = rawCmd.slice(1).split('@')[0].toLowerCase();
    matched = true;
  } else if (rawCmd.startsWith(discordPrefix)) {
    rawCmd = rawCmd.slice(discordPrefix.length).toLowerCase();
    matched = true;
  }

  if (!matched) return null;

  if (rawCmd === 'help' || rawCmd === 'start') {
    return { action: 'help' };
  }
  if (rawCmd === 'envs' || rawCmd === 'environments') {
    return { action: 'envs' };
  }
  if (rawCmd === 'status' || rawCmd === 'runs') {
    return { action: 'status' };
  }
  if (rawCmd !== 'build') {
    return null;
  }

  const parsed: ParsedBotCommand = { action: 'build' };
  const positional: string[] = [];

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if ((tok === '--bump' || tok === '-b') && tokens[i + 1]) {
      const val = tokens[++i].toLowerCase();
      if (val === 'patch' || val === 'minor' || val === 'major') {
        parsed.bump = val;
      }
    } else if ((tok === '--version' || tok === '-v') && tokens[i + 1]) {
      parsed.version = tokens[++i];
    } else if (tok === '--build-number' && tokens[i + 1]) {
      parsed.buildNumber = tokens[++i];
    } else if (tok === '--branch' && tokens[i + 1]) {
      parsed.branch = tokens[++i];
    } else if ((tok === '--notes' || tok === '-n') && tokens[i + 1]) {
      parsed.notes = tokens[++i];
    } else if (!tok.startsWith('-')) {
      positional.push(tok);
    }
  }

  if (positional[0]) parsed.env = positional[0];
  if (positional[1]) {
    const p = positional[1].toLowerCase();
    if (p === 'android' || p === 'ios' || p === 'all') {
      parsed.platform = p;
    } else if (!parsed.branch) {
      parsed.branch = positional[1];
    }
  }
  if (positional[2] && !parsed.branch) {
    parsed.branch = positional[2];
  }

  return parsed;
}

export function authorizeSender(
  config: MobshipConfig,
  sender: { userId: string; chatId: string },
): { allowed: boolean; reason?: string } {
  const allowedUsers = config.bot?.allowed_user_ids ?? [];
  const allowedChats = config.bot?.allowed_chat_ids ?? [];

  if (allowedChats.length > 0 && !allowedChats.includes(sender.chatId)) {
    return {
      allowed: false,
      reason: `Chat ID "${sender.chatId}" is not in bot.allowed_chat_ids.`,
    };
  }

  if (allowedUsers.length > 0 && !allowedUsers.includes(sender.userId)) {
    return {
      allowed: false,
      reason: `User ID "${sender.userId}" is not authorized to trigger builds.`,
    };
  }

  return { allowed: true };
}

export async function handleBotCommand(
  ctx: BotIncomingContext,
  config: MobshipConfig,
  ciProvider: CIProvider,
): Promise<BotReply> {
  const prefix = config.bot?.prefix ?? '!';
  const cmd = parseBotCommand(ctx.text, prefix);
  if (!cmd) {
    return { handled: false, text: '' };
  }

  const auth = authorizeSender(config, { userId: ctx.userId, chatId: ctx.chatId });
  if (!auth.allowed) {
    return {
      handled: true,
      isError: true,
      text: `⛔ Unauthorized: ${auth.reason}`,
    };
  }

  const p = ctx.channel === 'telegram' ? '/' : prefix;
  const envNames = Object.keys(config.environments);

  if (cmd.action === 'help') {
    return {
      handled: true,
      text: [
        `🤖 Mobship Bot — ${config.project.name} (${config.ci.provider})`,
        '',
        `Commands:`,
        `• ${p}build <env> [android|ios|all] [branch] [--bump patch|minor|major] [--version 1.2.3] [--notes "..."]`,
        `• ${p}envs — List available environments`,
        `• ${p}status — Show recent CI pipeline runs`,
        `• ${p}help — Show this help`,
        '',
        `Available environments: ${envNames.join(', ')}`,
      ].join('\n'),
    };
  }

  if (cmd.action === 'envs') {
    const lines = envNames.map((name) => {
      const env = config.environments[name];
      const groups = env.firebase_groups.length > 0 ? `groups: ${env.firebase_groups.join(', ')}` : '';
      const suffix = env.version_suffix ? `suffix: ${env.version_suffix}` : '';
      const meta = [suffix, groups].filter(Boolean).join(' | ');
      return `• ${name}${meta ? ` (${meta})` : ''}`;
    });
    return {
      handled: true,
      text: `🌍 Environments for ${config.project.name}:\n${lines.join('\n')}`,
    };
  }

  if (cmd.action === 'status') {
    try {
      const runs = await ciProvider.getRecentRuns(5);
      if (runs.length === 0) {
        return { handled: true, text: `No recent CI runs found for ${config.ci.repository}.` };
      }
      const lines = runs.map((r) => {
        const icon =
          r.conclusion === 'success' || r.status === 'success'
            ? '✅'
            : r.conclusion === 'failure' || r.status === 'failed'
              ? '❌'
              : '⏳';
        return `${icon} #${r.id} [${r.branch}] ${r.status}${r.conclusion ? ` (${r.conclusion})` : ''}\n   ${r.url}`;
      });
      return {
        handled: true,
        text: `📊 Recent CI Runs (${config.ci.repository}):\n${lines.join('\n')}`,
      };
    } catch (err) {
      return {
        handled: true,
        isError: true,
        text: `❌ Failed to fetch CI status: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // action === 'build'
  if (!cmd.env) {
    return {
      handled: true,
      isError: true,
      text: `⚠️ Please specify an environment.\nUsage: ${p}build <env> [android|ios|all] [branch]\nAvailable: ${envNames.join(', ')}`,
    };
  }

  if (!config.environments[cmd.env]) {
    return {
      handled: true,
      isError: true,
      text: `❌ Environment "${cmd.env}" not found in .mobship.yml.\nAvailable: ${envNames.join(', ')}`,
    };
  }

  const defaultPlatform =
    config.project.platforms.length === 1 ? config.project.platforms[0] : 'all';
  const platform = cmd.platform ?? defaultPlatform;
  const branch = cmd.branch ?? config.ci.default_branch;

  try {
    const result = await ciProvider.triggerBuild({
      branch,
      env: cmd.env,
      platform,
      version: cmd.version,
      buildNumber: cmd.buildNumber,
      bump: cmd.bump,
      notes: cmd.notes,
    });

    const triggeredBy = ctx.username ? ` by @${ctx.username}` : '';
    return {
      handled: true,
      text: [
        `🚀 Build triggered${triggeredBy}!`,
        `• Project: ${config.project.name}`,
        `• Env: ${cmd.env}`,
        `• Platform: ${platform}`,
        `• Branch: ${branch}`,
        cmd.bump ? `• Bump: ${cmd.bump}` : null,
        cmd.version ? `• Version: ${cmd.version}` : null,
        `• Pipeline: ${result.pipelineUrl}`,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  } catch (err) {
    return {
      handled: true,
      isError: true,
      text: `❌ Failed to trigger build: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
