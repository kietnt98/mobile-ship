import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import YAML from 'yaml';
import type { AutoBumpStrategy, MobshipConfig, ProjectType } from '../config/schema.js';

export type SemverBump = 'major' | 'minor' | 'patch';

export interface ResolveVersionOptions {
  cwd?: string;
  envName: string;
  overrideVersion?: string;
  overrideBuildNumber?: string | number;
  bump?: SemverBump;
  envVars?: NodeJS.ProcessEnv;
  commits?: string[];
  now?: Date;
}

export interface ResolvedVersion {
  baseVersion: string;
  versionName: string;
  buildNumber: string;
  fullVersion: string;
  tagName: string;
  autoTag: boolean;
}

export function parseSemverParts(version: string): { major: number; minor: number; patch: number } {
  const clean = version.split('-')[0].split('+')[0].replace(/^v/i, '');
  const parts = clean.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) {
    throw new Error(`Cannot parse non-semver version "${version}"`);
  }
  return {
    major: parts[0] ?? 0,
    minor: parts[1] ?? 0,
    patch: parts[2] ?? 0,
  };
}

export function bumpSemver(version: string, bump: SemverBump): string {
  const { major, minor, patch } = parseSemverParts(version);
  switch (bump) {
    case 'major':
      return `${major + 1}.0.0`;
    case 'minor':
      return `${major}.${minor + 1}.0`;
    case 'patch':
      return `${major}.${minor}.${patch + 1}`;
  }
}

export function detectConventionalBump(commitMessages: string[]): SemverBump | undefined {
  if (commitMessages.length === 0) return undefined;

  let detected: SemverBump | undefined;
  for (const msg of commitMessages) {
    const trimmed = msg.trim();
    if (!trimmed) continue;

    if (
      /^[a-zA-Z]+(\([^)]+\))?!:/.test(trimmed) ||
      /BREAKING[ -]CHANGE:/i.test(trimmed)
    ) {
      return 'major';
    }
    if (/^feat(\([^)]+\))?:/i.test(trimmed)) {
      detected = 'minor';
    } else if (!detected) {
      detected = 'patch';
    }
  }

  return detected;
}

function getCommitMessagesSinceLastTag(cwd: string): string[] {
  let rangeArgs: string[] = [];
  try {
    const latestTag = execFileSync('git', ['describe', '--tags', '--abbrev=0'], {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (latestTag) {
      rangeArgs = [`${latestTag}..HEAD`];
    }
  } catch {
    // No tags yet
  }

  try {
    const raw = execFileSync(
      'git',
      ['log', ...rangeArgs, '-n', '50', '--no-merges', '--pretty=format:%s%n%b%x1e'],
      {
        cwd,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    return raw
      .split('\x1e')
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function getGitShortMeta(cwd: string): { branch: string; sha: string } {
  const run = (args: string[], fallback: string) => {
    try {
      return (
        execFileSync('git', args, {
          cwd,
          encoding: 'utf-8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim() || fallback
      );
    } catch {
      return fallback;
    }
  };
  return {
    branch: run(['rev-parse', '--abbrev-ref', 'HEAD'], 'main'),
    sha: run(['rev-parse', '--short', 'HEAD'], '0000000'),
  };
}

export function applyTemplateFormat(
  template: string,
  tokens: Record<string, string>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) =>
    key in tokens ? tokens[key] : match,
  );
}

export function readVersionFromProjectFile(
  projectType: ProjectType,
  cwd: string,
  androidDir?: string,
  iosDir?: string,
): { versionName?: string; buildNumber?: string } {
  if (projectType === 'flutter') {
    const pubspecPath = path.join(cwd, 'pubspec.yaml');
    if (fs.existsSync(pubspecPath)) {
      const parsed = YAML.parse(fs.readFileSync(pubspecPath, 'utf-8')) as { version?: string };
      if (parsed?.version) {
        const [ver, build] = String(parsed.version).split('+');
        return { versionName: ver?.trim(), buildNumber: build?.trim() };
      }
    }
    return {};
  }

  if (projectType === 'android') {
    const baseDir = path.join(cwd, androidDir ?? '.');
    const candidates = [
      path.join(baseDir, 'app', 'build.gradle.kts'),
      path.join(baseDir, 'app', 'build.gradle'),
      path.join(baseDir, 'build.gradle.kts'),
      path.join(baseDir, 'build.gradle'),
    ];
    for (const file of candidates) {
      if (!fs.existsSync(file)) continue;
      const content = fs.readFileSync(file, 'utf-8');
      const verMatch = content.match(/versionName\s*[= ]+\s*["']([^"']+)["']/);
      const codeMatch = content.match(/versionCode\s*[= ]+\s*(\d+)/);
      if (verMatch || codeMatch) {
        return { versionName: verMatch?.[1], buildNumber: codeMatch?.[1] };
      }
    }
    return {};
  }

  if (projectType === 'ios') {
    const baseDir = path.join(cwd, iosDir ?? '.');
    if (fs.existsSync(baseDir)) {
      const entries = fs.readdirSync(baseDir);
      const xcodeproj = entries.find((e) => e.endsWith('.xcodeproj'));
      if (xcodeproj) {
        const pbxproj = path.join(baseDir, xcodeproj, 'project.pbxproj');
        if (fs.existsSync(pbxproj)) {
          const content = fs.readFileSync(pbxproj, 'utf-8');
          const verMatch = content.match(/MARKETING_VERSION\s*=\s*([^;]+);/);
          const buildMatch = content.match(/CURRENT_PROJECT_VERSION\s*=\s*([^;]+);/);
          if (verMatch || buildMatch) {
            return {
              versionName: verMatch?.[1]?.replace(/["']/g, '').trim(),
              buildNumber: buildMatch?.[1]?.replace(/["']/g, '').trim(),
            };
          }
        }
      }
    }
    return {};
  }

  return {};
}

function readVersionFromGitTag(cwd: string, tagPrefix: string, envName: string): string | undefined {
  const patterns = [`${envName}/${tagPrefix}*`, `${tagPrefix}*`];
  for (const pattern of patterns) {
    try {
      const tag = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', pattern], {
        cwd,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (!tag) continue;
      const semverMatch = tag.match(/(\d+\.\d+\.\d+)/);
      if (semverMatch) return semverMatch[1];
      return tag.startsWith(tagPrefix) ? tag.slice(tagPrefix.length) : tag;
    } catch {
      // try next pattern
    }
  }
  return undefined;
}

function getGitCommitCount(cwd: string): number {
  try {
    const out = execFileSync('git', ['rev-list', '--count', 'HEAD'], {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const count = Number.parseInt(out, 10);
    return Number.isNaN(count) ? 1 : count;
  } catch {
    return 1;
  }
}

function runCustomVersionCommand(
  command: string,
  cwd: string,
  envName: string,
): { versionName?: string; buildNumber?: string } {
  const output = execSync(command, {
    cwd,
    encoding: 'utf-8',
    env: { ...process.env, MOBSHIP_ENV: envName },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

  if (output.startsWith('{')) {
    const parsed = JSON.parse(output) as {
      versionName?: string;
      version?: string;
      buildNumber?: string | number;
      build?: string | number;
    };
    return {
      versionName: parsed.versionName ?? parsed.version,
      buildNumber:
        parsed.buildNumber !== undefined
          ? String(parsed.buildNumber)
          : parsed.build !== undefined
            ? String(parsed.build)
            : undefined,
    };
  }

  const [ver, build] = output.split('+');
  return { versionName: ver?.trim(), buildNumber: build?.trim() };
}

function formatTimestampBuildNumber(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yy = String(date.getUTCFullYear()).slice(-2);
  return `${yy}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}`;
}

export function resolveVersion(
  config: MobshipConfig,
  options: ResolveVersionOptions,
): ResolvedVersion {
  const cwd = options.cwd ?? process.cwd();
  const envVars = options.envVars ?? process.env;
  const now = options.now ?? new Date();
  const { versioning, project } = config;
  const envConfig = config.environments[options.envName];

  let customResult: { versionName?: string; buildNumber?: string } | null = null;
  const getCustom = () => {
    if (customResult !== null) return customResult;
    if (!versioning.command) {
      throw new Error(
        'versioning.command is required when using "custom_command" strategy in .mobship.yml',
      );
    }
    customResult = runCustomVersionCommand(versioning.command, cwd, options.envName);
    return customResult;
  };

  let projectFileResult: { versionName?: string; buildNumber?: string } | null = null;
  const getProjectFile = () => {
    if (projectFileResult !== null) return projectFileResult;
    projectFileResult = readVersionFromProjectFile(
      project.type,
      cwd,
      project.android_dir,
      project.ios_dir,
    );
    return projectFileResult;
  };

  // 1. Resolve baseVersion
  let baseVersion = options.overrideVersion?.trim();
  const isManualOverride = Boolean(baseVersion);

  if (!baseVersion) {
    switch (versioning.version_strategy) {
      case 'project_file':
        baseVersion = getProjectFile().versionName ?? versioning.default_version;
        break;
      case 'git_tag':
        baseVersion =
          readVersionFromGitTag(cwd, versioning.tag_prefix, options.envName) ??
          versioning.default_version;
        break;
      case 'custom_command':
        baseVersion = getCustom().versionName ?? versioning.default_version;
        break;
      case 'manual':
        baseVersion = versioning.default_version;
        break;
    }
  }

  // 2. Apply explicit --bump OR declarative auto_bump rule (env override > global)
  if (!isManualOverride) {
    let effectiveBump: SemverBump | undefined = options.bump;
    if (!effectiveBump) {
      const autoBump: AutoBumpStrategy = envConfig?.auto_bump ?? versioning.auto_bump ?? 'none';
      if (autoBump === 'major' || autoBump === 'minor' || autoBump === 'patch') {
        effectiveBump = autoBump;
      } else if (autoBump === 'conventional') {
        const commits = options.commits ?? getCommitMessagesSinceLastTag(cwd);
        effectiveBump = detectConventionalBump(commits);
      }
    }

    if (effectiveBump) {
      baseVersion = bumpSemver(baseVersion, effectiveBump);
    }
  }

  // 3. Resolve buildNumber
  const ciRunRaw = envVars.GITHUB_RUN_NUMBER ?? envVars.CI_PIPELINE_IID ?? '1';
  let buildNumber =
    options.overrideBuildNumber !== undefined && String(options.overrideBuildNumber).trim() !== ''
      ? String(options.overrideBuildNumber).trim()
      : undefined;

  if (!buildNumber) {
    switch (versioning.build_number_strategy) {
      case 'project_file': {
        const raw = Number.parseInt(getProjectFile().buildNumber ?? '1', 10);
        buildNumber = String((Number.isNaN(raw) ? 1 : raw) + versioning.build_number_offset);
        break;
      }
      case 'ci_run': {
        const parsed = Number.parseInt(ciRunRaw, 10);
        buildNumber = String((Number.isNaN(parsed) ? 1 : parsed) + versioning.build_number_offset);
        break;
      }
      case 'timestamp': {
        buildNumber = formatTimestampBuildNumber(now);
        break;
      }
      case 'git_commit_count': {
        buildNumber = String(getGitCommitCount(cwd) + versioning.build_number_offset);
        break;
      }
      case 'custom_command': {
        buildNumber = getCustom().buildNumber ?? '1';
        break;
      }
      case 'manual': {
        buildNumber = String(1 + versioning.build_number_offset);
        break;
      }
    }
  }

  // 4. Apply declarative format template (env.version_format > versioning.format)
  const formatTemplate = envConfig?.version_format ?? versioning.format;
  const pad = (n: number) => String(n).padStart(2, '0');
  const gitMeta = getGitShortMeta(cwd);

  let semverTokens = { major: '0', minor: '0', patch: '0' };
  try {
    const parsed = parseSemverParts(baseVersion);
    semverTokens = {
      major: String(parsed.major),
      minor: String(parsed.minor),
      patch: String(parsed.patch),
    };
  } catch {
    // non-semver baseVersion is still allowed with custom formats
  }

  const tokens: Record<string, string> = {
    ...semverTokens,
    version: baseVersion,
    build: buildNumber,
    run: ciRunRaw,
    env: options.envName,
    branch: gitMeta.branch.replace(/[^a-zA-Z0-9._-]/g, '-'),
    sha: gitMeta.sha,
    YYYY: String(now.getUTCFullYear()),
    YY: String(now.getUTCFullYear()).slice(-2),
    MM: pad(now.getUTCMonth() + 1),
    DD: pad(now.getUTCDate()),
  };

  let versionName =
    !isManualOverride && formatTemplate
      ? applyTemplateFormat(formatTemplate, tokens)
      : baseVersion;

  const suffix = envConfig?.version_suffix ?? '';
  const formatHasEnv = Boolean(formatTemplate && formatTemplate.includes('{env}'));
  if (suffix && !formatHasEnv && !versionName.endsWith(suffix)) {
    versionName = `${versionName}${suffix}`;
  }

  const tagName = applyTemplateFormat(versioning.tag_format ?? '{env}/v{version}+{build}', {
    ...tokens,
    version: versionName,
  });

  return {
    baseVersion,
    versionName,
    buildNumber,
    fullVersion: `${versionName}+${buildNumber}`,
    tagName,
    autoTag: versioning.auto_tag ?? false,
  };
}
