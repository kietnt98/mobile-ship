import * as p from '@clack/prompts';
import pc from 'picocolors';
import { getEnvSecretVarName, loadConfig, saveConfig } from '../../core/config/loader.js';
import { generateProjectFiles } from '../../templates/generator.js';

export function runEnvListCommand(cwd = process.cwd()): void {
  const config = loadConfig(cwd);
  console.log(pc.bold(`\nEnvironments in .mobship.yml (${Object.keys(config.environments).length}):\n`));
  for (const [name, env] of Object.entries(config.environments)) {
    console.log(`  ${pc.cyan(name)}`);
    if (env.android_flavor) console.log(`    Android flavor : ${env.android_flavor}`);
    if (env.ios_scheme) console.log(`    iOS scheme     : ${env.ios_scheme}`);
    if (env.version_suffix) console.log(`    Version suffix : ${env.version_suffix}`);
    if (env.dart_define_file) console.log(`    Dart define    : ${env.dart_define_file}`);
    if (env.firebase_groups.length > 0) {
      console.log(`    Firebase groups: ${env.firebase_groups.join(', ')}`);
    }
  }
  console.log('');
}

export async function runEnvAddCommand(
  nameArg?: string,
  options: {
    flavor?: string;
    scheme?: string;
    suffix?: string;
    groups?: string;
    cwd?: string;
  } = {},
): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);
  const hasAndroid = config.project.platforms.includes('android');
  const hasIos = config.project.platforms.includes('ios');

  let envName = nameArg?.trim();
  if (!envName) {
    const res = await p.text({
      message: 'New environment name (e.g. uat, qa, client-a):',
      validate: (v) => {
        if (!v.trim()) return 'Environment name is required';
        if (!/^[a-zA-Z0-9_-]+$/.test(v.trim())) return 'Use alphanumeric, dash, or underscore only';
        if (config.environments[v.trim()]) return `Environment "${v.trim()}" already exists`;
        return undefined;
      },
    });
    if (p.isCancel(res)) {
      p.cancel('Cancelled.');
      process.exit(0);
    }
    envName = res.trim();
  }

  if (config.environments[envName]) {
    throw new Error(`Environment "${envName}" already exists in .mobship.yml`);
  }

  const flavor =
    options.flavor ??
    (hasAndroid ? envName : undefined);
  const scheme =
    options.scheme ??
    (hasIos
      ? config.project.type === 'flutter'
        ? envName
        : `${config.project.name}-${envName}`
      : undefined);

  const groups = (options.groups ?? 'qa-team')
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean);

  config.environments[envName] = {
    android_flavor: flavor,
    ios_scheme: scheme,
    ios_export_method: 'ad-hoc',
    version_suffix: options.suffix?.trim() || undefined,
    build_args: [],
    firebase_android_app_id_env: hasAndroid
      ? getEnvSecretVarName('FIREBASE_ANDROID_APP_ID', envName)
      : undefined,
    firebase_ios_app_id_env: hasIos
      ? getEnvSecretVarName('FIREBASE_IOS_APP_ID', envName)
      : undefined,
    firebase_groups: groups,
    promotable_to_store: false,
  };

  saveConfig(config, cwd);
  generateProjectFiles(config, cwd);

  console.log(pc.green(`✔ Added environment "${envName}" and updated CI workflow & secrets checklist.`));
}

export function runEnvRemoveCommand(name: string, cwd = process.cwd()): void {
  const config = loadConfig(cwd);
  if (!config.environments[name]) {
    throw new Error(`Environment "${name}" does not exist in .mobship.yml`);
  }
  if (Object.keys(config.environments).length <= 1) {
    throw new Error('Cannot remove the last remaining environment.');
  }

  delete config.environments[name];
  saveConfig(config, cwd);
  generateProjectFiles(config, cwd);

  console.log(pc.green(`✔ Removed environment "${name}" and updated CI workflow & secrets checklist.`));
}
