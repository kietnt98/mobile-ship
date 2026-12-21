import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import YAML from 'yaml';
import type { MobshipConfig, ProjectType } from '../config/schema.js';

export type SemverBump = 'major' | 'minor' | 'patch';

export interface ResolveVersionOptions {
  cwd?: string;
  envName: string;
  overrideVersion?: string;
  overrideBuildNumber?: string | number;
  bump?: SemverBump;
  envVars?: NodeJS.ProcessEnv;
}

export interface ResolvedVersion {
  baseVersion: string;
  versionName: string;
  buildNumber: string;
  fullVersion: string;
}

export function bumpSemver(version: string, bump: SemverBump): string {
  const clean = version.split('-')[0].split('+')[0];
  const parts = clean.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) {
    throw new Error(`Cannot bump non-semver version "${version}"`);
  }
  const major = parts[0] ?? 0;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;

  switch (bump) {
    case 'major':
      return `${major + 1}.0.0`;
    case 'minor':
      return `${major}.${minor + 1}.0`;
    case 'patch':
      return `${major}.${minor}.${patch + 1}`;
  }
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

function readVersionFromGitTag(cwd: string, tagPrefix: string): string | undefined {
  try {
    const tag = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', `${tagPrefix}*`], {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!tag) return undefined;
    return tag.startsWith(tagPrefix) ? tag.slice(tagPrefix.length) : tag;
  } catch {
    return undefined;
  }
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

  // Support JSON output: { "versionName": "1.2.3", "buildNumber": "45" }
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

  // Support "1.2.3+45" or "1.2.3"
  const [ver, build] = output.split('+');
  return { versionName: ver?.trim(), buildNumber: build?.trim() };
}

function formatTimestampBuildNumber(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  // YYMMDDHHmm fits safely in Android 32-bit int versionCode (max 2,147,483,647)
  const yy = String(date.getUTCFullYear()).slice(-2);
  return `${yy}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}`;
}

export function resolveVersion(
  config: MobshipConfig,
  options: ResolveVersionOptions,
): ResolvedVersion {
  const cwd = options.cwd ?? process.cwd();
  const envVars = options.envVars ?? process.env;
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
  if (!baseVersion) {
    switch (versioning.version_strategy) {
      case 'project_file':
        baseVersion = getProjectFile().versionName ?? versioning.default_version;
        break;
      case 'git_tag':
        baseVersion =
          readVersionFromGitTag(cwd, versioning.tag_prefix) ?? versioning.default_version;
        break;
      case 'custom_command':
        baseVersion = getCustom().versionName ?? versioning.default_version;
        break;
      case 'manual':
        baseVersion = versioning.default_version;
        break;
    }
  }

  if (options.bump) {
    baseVersion = bumpSemver(baseVersion, options.bump);
  }

  // 2. Resolve buildNumber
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
        const ciNum = envVars.GITHUB_RUN_NUMBER ?? envVars.CI_PIPELINE_IID ?? '1';
        const parsed = Number.parseInt(ciNum, 10);
        buildNumber = String((Number.isNaN(parsed) ? 1 : parsed) + versioning.build_number_offset);
        break;
      }
      case 'timestamp': {
        buildNumber = formatTimestampBuildNumber();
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

  const suffix = envConfig?.version_suffix ?? '';
  const versionName = suffix && !baseVersion.endsWith(suffix) ? `${baseVersion}${suffix}` : baseVersion;

  return {
    baseVersion,
    versionName,
    buildNumber,
    fullVersion: `${versionName}+${buildNumber}`,
  };
}
