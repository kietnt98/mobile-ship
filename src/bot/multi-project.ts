import fs from 'node:fs';
import YAML from 'yaml';
import { z } from 'zod';
import { CIProviderTypeSchema, PlatformSchema } from '../core/config/schema.js';
import type { SemverBump } from '../core/versioning/resolver.js';
import type { CIProvider } from '../providers/ci/types.js';
import type { BotIncomingContext, BotReply } from './command-handler.js';

export const ProjectEntrySchema = z.object({
  provider: CIProviderTypeSchema,
  repository: z.string().min(1),
  host: z.string().url().optional(),
  default_branch: z.string().default('main'),
  platforms: z.array(PlatformSchema).min(1).default(['android', 'ios']),
  environments: z.array(z.string().min(1)).min(1),
});
export type BotProjectEntry = z.infer<typeof ProjectEntrySchema>;

export const MultiProjectBotConfigSchema = z.object({
  prefix: z.string().min(1).default('!'),
  allowed_user_ids: z.array(z.union([z.string(), z.number()]).transform(String)).default([]),
  allowed_chat_ids: z.array(z.union([z.string(), z.number()]).transform(String)).default([]),
  projects: z
    .record(z.string().regex(/^[a-zA-Z0-9_-]+$/), ProjectEntrySchema)
    .refine((p) => Object.keys(p).length > 0, { message: 'At least one project is required' }),
});
export type MultiProjectBotConfig = z.infer<typeof MultiProjectBotConfigSchema>;

export function loadMultiProjectBotConfig(filePath: string): MultiProjectBotConfig {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Multi-project bot config not found at ${filePath}`);
  }
  const parsed = YAML.parse(fs.readFileSync(filePath, 'utf-8'));
  const result = MultiProjectBotConfigSchema.safeParse(parsed);
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid multi-project bot config (${filePath}):\n${details}`);
  }
  return result.data;
}

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(input)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

export async function handleMultiProjectBotCommand(
  ctx: BotIncomingContext,
  config: MultiProjectBotConfig,
  getProvider: (projectName: string, entry: BotProjectEntry) => CIProvider,
): Promise<BotReply> {
  const trimmed = ctx.text.trim();
  if (!trimmed) return { handled: false, text: '' };

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) return { handled: false, text: '' };

  let rawCmd = tokens[0];
  let matched = false;
  if (rawCmd.startsWith('/')) {
    rawCmd = rawCmd.slice(1).split('@')[0].toLowerCase();
    matched = true;
  } else if (rawCmd.startsWith(config.prefix)) {
    rawCmd = rawCmd.slice(config.prefix.length).toLowerCase();
    matched = true;
  }
  if (!matched) return { handled: false, text: '' };

  if (!['help', 'start', 'projects', 'envs', 'status', 'build'].includes(rawCmd)) {
    return { handled: false, text: '' };
  }

  // Authorization check
  if (config.allowed_chat_ids.length > 0 && !config.allowed_chat_ids.includes(ctx.chatId)) {
    return {
      handled: true,
      isError: true,
      text: `⛔ Unauthorized: Chat ID "${ctx.chatId}" is not in allowed_chat_ids.`,
    };
  }
  if (config.allowed_user_ids.length > 0 && !config.allowed_user_ids.includes(ctx.userId)) {
    return {
      handled: true,
      isError: true,
      text: `⛔ Unauthorized: User ID "${ctx.userId}" is not authorized.`,
    };
  }

  const p = ctx.channel === 'telegram' ? '/' : config.prefix;
  const projectNames = Object.keys(config.projects);

  if (rawCmd === 'help' || rawCmd === 'start') {
    return {
      handled: true,
      text: [
        `🤖 Mobship Multi-Project Bot (${projectNames.length} projects)`,
        '',
        'Commands:',
        `• ${p}projects — List all managed mobile projects`,
        `• ${p}envs <project> — List environments of a project`,
        `• ${p}status <project> — Show recent CI runs of a project`,
        `• ${p}build <project> <env> [android|ios|all] [branch] [--bump patch|minor|major] [--version x.y.z] [--notes "..."]`,
        '',
        `Projects: ${projectNames.join(', ')}`,
      ].join('\n'),
    };
  }

  if (rawCmd === 'projects') {
    const lines = projectNames.map((name) => {
      const entry = config.projects[name];
      return `• ${name} (${entry.provider}: ${entry.repository}) — envs: ${entry.environments.join(', ')}`;
    });
    return { handled: true, text: `📱 Managed Projects:\n${lines.join('\n')}` };
  }

  const projectName = tokens[1];
  if (!projectName || !config.projects[projectName]) {
    return {
      handled: true,
      isError: true,
      text: `❌ Please specify a valid project.\nAvailable projects: ${projectNames.join(', ')}`,
    };
  }
  const project = config.projects[projectName];

  if (rawCmd === 'envs') {
    return {
      handled: true,
      text: `🌍 Environments for ${projectName}: ${project.environments.join(', ')}`,
    };
  }

  const ciProvider = getProvider(projectName, project);

  if (rawCmd === 'status') {
    try {
      const runs = await ciProvider.getRecentRuns(5);
      if (runs.length === 0) {
        return { handled: true, text: `No recent CI runs found for ${projectName}.` };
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
      return { handled: true, text: `📊 Recent CI Runs (${projectName}):\n${lines.join('\n')}` };
    } catch (err) {
      return {
        handled: true,
        isError: true,
        text: `❌ Failed to fetch status for ${projectName}: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // rawCmd === 'build'
  const envName = tokens[2];
  if (!envName || !project.environments.includes(envName)) {
    return {
      handled: true,
      isError: true,
      text: `❌ Invalid environment "${envName ?? ''}" for ${projectName}.\nAvailable: ${project.environments.join(', ')}`,
    };
  }

  let platform: 'android' | 'ios' | 'all' =
    project.platforms.length === 1 ? project.platforms[0] : 'all';
  let branch = project.default_branch;
  let bump: SemverBump | undefined;
  let version: string | undefined;
  let buildNumber: string | undefined;
  let notes: string | undefined;

  const restPositional: string[] = [];
  for (let i = 3; i < tokens.length; i++) {
    const tok = tokens[i];
    if ((tok === '--bump' || tok === '-b') && tokens[i + 1]) {
      const v = tokens[++i].toLowerCase();
      if (v === 'patch' || v === 'minor' || v === 'major') bump = v;
    } else if ((tok === '--version' || tok === '-v') && tokens[i + 1]) {
      version = tokens[++i];
    } else if (tok === '--build-number' && tokens[i + 1]) {
      buildNumber = tokens[++i];
    } else if (tok === '--branch' && tokens[i + 1]) {
      branch = tokens[++i];
    } else if ((tok === '--notes' || tok === '-n') && tokens[i + 1]) {
      notes = tokens[++i];
    } else if (!tok.startsWith('-')) {
      restPositional.push(tok);
    }
  }

  if (restPositional[0]) {
    const pVal = restPositional[0].toLowerCase();
    if (pVal === 'android' || pVal === 'ios' || pVal === 'all') {
      platform = pVal;
    } else {
      branch = restPositional[0];
    }
  }
  if (restPositional[1]) {
    branch = restPositional[1];
  }

  try {
    const res = await ciProvider.triggerBuild({
      branch,
      env: envName,
      platform,
      version,
      buildNumber,
      bump,
      notes,
    });
    const by = ctx.username ? ` by @${ctx.username}` : '';
    return {
      handled: true,
      text: [
        `🚀 Build triggered${by}!`,
        `• Project: ${projectName} (${project.repository})`,
        `• Env: ${envName}`,
        `• Platform: ${platform}`,
        `• Branch: ${branch}`,
        bump ? `• Bump: ${bump}` : null,
        version ? `• Version: ${version}` : null,
        `• Pipeline: ${res.pipelineUrl}`,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  } catch (err) {
    return {
      handled: true,
      isError: true,
      text: `❌ Failed to trigger build for ${projectName}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
