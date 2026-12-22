import * as p from '@clack/prompts';
import pc from 'picocolors';
import { saveConfig, getEnvSecretVarName } from '../../core/config/loader.js';
import type {
  BuildNumberStrategy,
  CIProviderType,
  EnvironmentConfig,
  MobshipConfig,
  Platform,
  ProjectType,
  VersionStrategy,
} from '../../core/config/schema.js';
import { detectGitInfo } from '../../core/detectors/git.js';
import { detectProject } from '../../core/detectors/project.js';
import { generateProjectFiles } from '../../templates/generator.js';

export interface InitCommandOptions {
  yes?: boolean;
  cwd?: string;
}

function assertNotCancelled<T>(value: T | symbol): T {
  if (p.isCancel(value)) {
    p.cancel('Setup cancelled.');
    process.exit(0);
  }
  return value as T;
}

export function buildDefaultConfig(cwd = process.cwd()): MobshipConfig {
  const detectedProject = detectProject(cwd);
  const detectedGit = detectGitInfo(cwd);

  const projectType: ProjectType = detectedProject.type ?? 'flutter';
  const platforms: Platform[] = detectedProject.platforms;
  const provider: CIProviderType = detectedGit.provider ?? 'github';
  const repository = detectedGit.repository ?? `org/${detectedProject.name}`;

  return {
    project: {
      name: detectedProject.name,
      type: projectType,
      platforms,
      android_dir: detectedProject.androidDir,
      ios_dir: detectedProject.iosDir,
    },
    ci: {
      provider,
      repository,
      host: detectedGit.host,
      default_branch: detectedGit.currentBranch || 'main',
      cli_package: 'github:kietnt98/mobile-ship',
    },
    versioning: {
      version_strategy: 'project_file',
      build_number_strategy: 'ci_run',
      build_number_offset: 0,
      auto_bump: 'none',
      auto_tag: false,
      tag_format: '{env}/v{version}+{build}',
      tag_prefix: 'v',
      default_version: '1.0.0',
    },
    environments: {
      dev: {
        android_flavor: 'dev',
        ios_scheme: projectType === 'flutter' ? 'dev' : `${detectedProject.name}-Dev`,
        ios_export_method: 'ad-hoc',
        version_suffix: '-dev',
        build_args: [],
        firebase_android_app_id_env: getEnvSecretVarName('FIREBASE_ANDROID_APP_ID', 'dev'),
        firebase_ios_app_id_env: getEnvSecretVarName('FIREBASE_IOS_APP_ID', 'dev'),
        firebase_groups: ['internal-devs'],
        promotable_to_store: false,
      },
      staging: {
        android_flavor: 'staging',
        ios_scheme: projectType === 'flutter' ? 'staging' : `${detectedProject.name}-Staging`,
        ios_export_method: 'ad-hoc',
        version_suffix: '-staging',
        build_args: [],
        firebase_android_app_id_env: getEnvSecretVarName('FIREBASE_ANDROID_APP_ID', 'staging'),
        firebase_ios_app_id_env: getEnvSecretVarName('FIREBASE_IOS_APP_ID', 'staging'),
        firebase_groups: ['qa-team'],
        promotable_to_store: false,
      },
      prod: {
        android_flavor: 'prod',
        ios_scheme: projectType === 'flutter' ? 'prod' : `${detectedProject.name}-Prod`,
        ios_export_method: 'ad-hoc',
        build_args: [],
        firebase_android_app_id_env: getEnvSecretVarName('FIREBASE_ANDROID_APP_ID', 'prod'),
        firebase_ios_app_id_env: getEnvSecretVarName('FIREBASE_IOS_APP_ID', 'prod'),
        firebase_groups: ['stakeholders'],
        promotable_to_store: true,
      },
    },
    notifications: {
      telegram: { enabled: true, parse_mode: 'HTML' },
      discord: { enabled: false, username: 'Mobship Bot' },
    },
  };
}

export async function runInitCommand(options: InitCommandOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();

  if (options.yes) {
    const config = buildDefaultConfig(cwd);
    saveConfig(config, cwd);
    const files = generateProjectFiles(config, cwd);
    console.log(pc.green('✔ Initialized .mobship.yml and CI/Fastlane files:'));
    for (const f of files) {
      console.log(`  - ${f.relativePath} (${f.action})`);
    }
    return;
  }

  p.intro(pc.bgCyan(pc.black(' mobship init — Mobile CI/CD Automation Setup ')));

  const detectedProject = detectProject(cwd);
  const detectedGit = detectGitInfo(cwd);

  p.note(
    [
      `Detected project: ${pc.cyan(detectedProject.type ?? 'unknown')} (${detectedProject.name})`,
      `Detected Git CI : ${pc.cyan(detectedGit.provider ?? 'unknown')} (${detectedGit.repository ?? 'not detected'})`,
    ].join('\n'),
    'Auto-detection',
  );

  const projectName = assertNotCancelled(
    await p.text({
      message: 'Project name:',
      initialValue: detectedProject.name,
      validate: (v) => (v.trim() ? undefined : 'Project name is required'),
    }),
  );

  const projectType = assertNotCancelled(
    await p.select<ProjectType>({
      message: 'Mobile project type:',
      initialValue: detectedProject.type ?? 'flutter',
      options: [
        { value: 'flutter', label: 'Flutter' },
        { value: 'android', label: 'Android Native' },
        { value: 'ios', label: 'iOS Native' },
      ],
    }),
  );

  const platforms: Platform[] =
    projectType === 'flutter'
      ? assertNotCancelled(
          await p.multiselect<Platform>({
            message: 'Target platforms:',
            initialValues: detectedProject.platforms,
            options: [
              { value: 'android', label: 'Android' },
              { value: 'ios', label: 'iOS' },
            ],
            required: true,
          }),
        )
      : [projectType];

  const ciProvider = assertNotCancelled(
    await p.select<CIProviderType>({
      message: 'Git CI/CD platform:',
      initialValue: detectedGit.provider ?? 'github',
      options: [
        { value: 'github', label: 'GitHub Actions' },
        { value: 'gitlab', label: 'GitLab CI/CD (SaaS or GitLab Enterprise Self-Hosted)' },
      ],
    }),
  );

  let ciHost = detectedGit.host;
  if (ciProvider === 'gitlab') {
    const hostInput = assertNotCancelled(
      await p.text({
        message: 'GitLab host URL (leave blank for gitlab.com, or enter self-hosted e.g. https://git.company.com):',
        initialValue: detectedGit.host ?? '',
        placeholder: 'https://gitlab.com',
      }),
    );
    const trimmed = (hostInput ?? '').trim().replace(/\/+$/, '');
    ciHost = trimmed && trimmed !== 'https://gitlab.com' ? trimmed : undefined;
  }

  const repository = assertNotCancelled(
    await p.text({
      message: 'Git repository (e.g. org/my-app):',
      initialValue: detectedGit.repository ?? `org/${projectName}`,
      validate: (v) => (v.includes('/') ? undefined : 'Use format owner/repo'),
    }),
  );

  const defaultBranch = assertNotCancelled(
    await p.text({
      message: 'Default branch:',
      initialValue: detectedGit.currentBranch || 'main',
    }),
  );

  // Dynamic Versioning
  const versionStrategy = assertNotCancelled(
    await p.select<VersionStrategy>({
      message: 'How should versionName be resolved (Dynamic Versioning)?',
      initialValue: 'project_file',
      options: [
        { value: 'project_file', label: 'Project file (pubspec.yaml / build.gradle / project.pbxproj)' },
        { value: 'git_tag', label: 'Latest Git tag (e.g. v1.2.3)' },
        { value: 'custom_command', label: 'Custom shell command / script' },
        { value: 'manual', label: 'Manual (pass via --version or default_version)' },
      ],
    }),
  );

  const buildNumberStrategy = assertNotCancelled(
    await p.select<BuildNumberStrategy>({
      message: 'How should buildNumber (versionCode) be resolved?',
      initialValue: 'ci_run',
      options: [
        { value: 'ci_run', label: 'CI run number (GITHUB_RUN_NUMBER / CI_PIPELINE_IID)' },
        { value: 'project_file', label: 'Project file' },
        { value: 'timestamp', label: 'Timestamp (YYMMDDHHmm)' },
        { value: 'git_commit_count', label: 'Git commit count' },
        { value: 'custom_command', label: 'Custom shell command / script' },
        { value: 'manual', label: 'Manual (--build-number)' },
      ],
    }),
  );

  let customVersionCommand: string | undefined;
  if (versionStrategy === 'custom_command' || buildNumberStrategy === 'custom_command') {
    customVersionCommand = assertNotCancelled(
      await p.text({
        message: 'Custom version command (outputs "1.2.3+45" or JSON {"versionName","buildNumber"}):',
        placeholder: 'node scripts/get-version.js',
        validate: (v) => (v.trim() ? undefined : 'Command is required'),
      }),
    );
  }

  // Dynamic Environments
  const rawEnvNames = assertNotCancelled(
    await p.text({
      message: 'Environments (comma-separated, any names & count — e.g. dev, qa, uat, prod):',
      initialValue: 'dev, staging, prod',
      validate: (v) => {
        const names = v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (names.length === 0) return 'Enter at least one environment name';
        if (names.some((n) => !/^[a-zA-Z0-9_-]+$/.test(n))) {
          return 'Environment names must only contain letters, numbers, "-" or "_"';
        }
        return undefined;
      },
    }),
  );

  const envNames = rawEnvNames
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const environments: Record<string, EnvironmentConfig> = {};

  for (const envName of envNames) {
    const groupsRaw = assertNotCancelled(
      await p.text({
        message: `[${envName}] Firebase tester groups (comma-separated, optional):`,
        initialValue: envName.includes('prod') ? 'stakeholders' : 'qa-team',
      }),
    );

    const suffix = assertNotCancelled(
      await p.text({
        message: `[${envName}] Optional version suffix (leave blank for none, e.g. -${envName}):`,
        initialValue: envName.includes('prod') ? '' : `-${envName}`,
      }),
    );

    environments[envName] = {
      android_flavor: platforms.includes('android') ? envName : undefined,
      ios_scheme: platforms.includes('ios')
        ? projectType === 'flutter'
          ? envName
          : `${projectName}-${envName}`
        : undefined,
      ios_export_method: 'ad-hoc',
      version_suffix: suffix.trim() || undefined,
      build_args: [],
      firebase_android_app_id_env: platforms.includes('android')
        ? getEnvSecretVarName('FIREBASE_ANDROID_APP_ID', envName)
        : undefined,
      firebase_ios_app_id_env: platforms.includes('ios')
        ? getEnvSecretVarName('FIREBASE_IOS_APP_ID', envName)
        : undefined,
      firebase_groups: groupsRaw
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean),
      promotable_to_store: envName.includes('prod'),
    };
  }

  // Notifications
  const notifyChannels = assertNotCancelled(
    await p.multiselect<'telegram' | 'discord'>({
      message: 'Enable build release-note notifications:',
      initialValues: ['telegram'],
      options: [
        { value: 'telegram', label: 'Telegram Bot' },
        { value: 'discord', label: 'Discord Webhook' },
      ],
      required: false,
    }),
  );

  const config: MobshipConfig = {
    project: {
      name: projectName.trim(),
      type: projectType,
      platforms,
      android_dir: detectedProject.androidDir,
      ios_dir: detectedProject.iosDir,
    },
    ci: {
      provider: ciProvider,
      repository: repository.trim(),
      host: ciHost,
      default_branch: defaultBranch.trim() || 'main',
      cli_package: 'github:kietnt98/mobile-ship',
    },
    versioning: {
      version_strategy: versionStrategy,
      build_number_strategy: buildNumberStrategy,
      build_number_offset: 0,
      auto_bump: 'none',
      auto_tag: false,
      tag_format: '{env}/v{version}+{build}',
      tag_prefix: 'v',
      command: customVersionCommand?.trim(),
      default_version: '1.0.0',
    },
    environments,
    notifications: {
      telegram: {
        enabled: notifyChannels.includes('telegram'),
        parse_mode: 'HTML',
      },
      discord: {
        enabled: notifyChannels.includes('discord'),
        username: 'Mobship Bot',
      },
    },
  };

  saveConfig(config, cwd);
  const files = generateProjectFiles(config, cwd);

  p.note(
    [
      `${pc.green('✔')} .mobship.yml`,
      ...files.map((f) => `${pc.green('✔')} ${f.relativePath} (${f.action})`),
    ].join('\n'),
    'Generated Files',
  );

  p.outro(
    `Next steps:\n  1. Run ${pc.cyan('mobship auth login')} (if not using gh/glab CLI)\n  2. Run ${pc.cyan('mobship secrets setup')} to upload Firebase & Bot tokens to ${ciProvider}\n  3. Run ${pc.cyan(`mobship build --env ${envNames[0]}`)} to trigger your first build!`,
  );
}
