import fs from 'node:fs';
import crypto from 'node:crypto';
import { getEnvironmentConfig, getEnvSecretVarName, loadConfig } from '../../core/config/loader.js';
import { generateChangelog } from '../../core/changelog/generator.js';
import { resolveVersion, type SemverBump } from '../../core/versioning/resolver.js';

export interface ResolveBuildOptions {
  env: string;
  version?: string;
  buildNumber?: string;
  bump?: string;
  notes?: string;
  outputGithub?: boolean;
  outputDotenv?: string;
  json?: boolean;
  cwd?: string;
}

export interface ResolvedBuildContext {
  env: string;
  version_name: string;
  build_number: string;
  full_version: string;
  auto_tag: string;
  tag_name: string;
  android_flavor: string;
  ios_scheme: string;
  ios_export_method: string;
  dart_define_file: string;
  firebase_groups: string;
  firebase_android_app_id: string;
  firebase_ios_app_id: string;
  firebase_android_app_id_env: string;
  firebase_ios_app_id_env: string;
  release_notes: string;
}

export function resolveBuildContext(options: ResolveBuildOptions): ResolvedBuildContext {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);
  const { name, env } = getEnvironmentConfig(config, options.env);

  const validBump =
    options.bump && ['major', 'minor', 'patch'].includes(options.bump)
      ? (options.bump as SemverBump)
      : undefined;

  const resolvedVersion = resolveVersion(config, {
    cwd,
    envName: name,
    overrideVersion: options.version || undefined,
    overrideBuildNumber: options.buildNumber || undefined,
    bump: validBump,
  });

  const releaseNotes = options.notes?.trim()
    ? options.notes.trim()
    : generateChangelog({ cwd });

  return {
    env: name,
    version_name: resolvedVersion.versionName,
    build_number: resolvedVersion.buildNumber,
    full_version: resolvedVersion.fullVersion,
    auto_tag: String(resolvedVersion.autoTag),
    tag_name: resolvedVersion.tagName,
    android_flavor: env.android_flavor ?? '',
    ios_scheme: env.ios_scheme ?? '',
    ios_export_method: env.ios_export_method ?? 'ad-hoc',
    dart_define_file: env.dart_define_file ?? '',
    firebase_groups: env.firebase_groups.join(','),
    firebase_android_app_id: env.firebase_android_app_id ?? '',
    firebase_ios_app_id: env.firebase_ios_app_id ?? '',
    firebase_android_app_id_env:
      env.firebase_android_app_id_env ?? getEnvSecretVarName('FIREBASE_ANDROID_APP_ID', name),
    firebase_ios_app_id_env:
      env.firebase_ios_app_id_env ?? getEnvSecretVarName('FIREBASE_IOS_APP_ID', name),
    release_notes: releaseNotes,
  };
}

function writeGithubOutput(ctx: ResolvedBuildContext): void {
  const outputPath = process.env.GITHUB_OUTPUT;
  const lines: string[] = [];

  for (const [key, value] of Object.entries(ctx)) {
    if (value.includes('\n')) {
      const delimiter = `EOF_${crypto.randomBytes(6).toString('hex')}`;
      lines.push(`${key}<<${delimiter}\n${value}\n${delimiter}`);
    } else {
      lines.push(`${key}=${value}`);
    }
  }

  const content = `${lines.join('\n')}\n`;
  if (outputPath) {
    fs.appendFileSync(outputPath, content, 'utf-8');
  } else {
    process.stdout.write(content);
  }
}

function writeDotenvOutput(ctx: ResolvedBuildContext, filePath: string): void {
  const lines = [
    `MOBSHIP_ENV=${ctx.env}`,
    `MOBSHIP_VERSION_NAME=${ctx.version_name}`,
    `MOBSHIP_BUILD_NUMBER=${ctx.build_number}`,
    `MOBSHIP_AUTO_TAG=${ctx.auto_tag}`,
    `MOBSHIP_TAG_NAME=${ctx.tag_name}`,
    `MOBSHIP_ANDROID_FLAVOR=${ctx.android_flavor}`,
    `MOBSHIP_IOS_SCHEME=${ctx.ios_scheme}`,
    `MOBSHIP_IOS_EXPORT_METHOD=${ctx.ios_export_method}`,
    `MOBSHIP_DART_DEFINE_FILE=${ctx.dart_define_file}`,
    `MOBSHIP_FIREBASE_GROUPS=${ctx.firebase_groups}`,
    `MOBSHIP_FIREBASE_ANDROID_APP_ID=${ctx.firebase_android_app_id}`,
    `MOBSHIP_FIREBASE_IOS_APP_ID=${ctx.firebase_ios_app_id}`,
    `MOBSHIP_FIREBASE_ANDROID_APP_ID_ENV=${ctx.firebase_android_app_id_env}`,
    `MOBSHIP_FIREBASE_IOS_APP_ID_ENV=${ctx.firebase_ios_app_id_env}`,
    `MOBSHIP_RELEASE_NOTES=${ctx.release_notes.replace(/\r?\n/g, '\\n')}`,
  ];
  fs.writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf-8');
}

export function runResolveBuildCommand(options: ResolveBuildOptions): void {
  const ctx = resolveBuildContext(options);

  if (options.outputGithub) {
    writeGithubOutput(ctx);
    return;
  }

  if (options.outputDotenv) {
    writeDotenvOutput(ctx, options.outputDotenv);
    return;
  }

  console.log(JSON.stringify(ctx, null, 2));
}
