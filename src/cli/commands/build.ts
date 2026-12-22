import * as p from '@clack/prompts';
import pc from 'picocolors';
import { resolveProviderToken } from '../../core/auth/store.js';
import { getEnvironmentConfig, loadConfig } from '../../core/config/loader.js';
import { detectGitInfo } from '../../core/detectors/git.js';
import { resolveVersion, type SemverBump } from '../../core/versioning/resolver.js';
import { createCIProvider } from '../../providers/ci/factory.js';

export interface BuildCommandOptions {
  env?: string;
  platform?: 'android' | 'ios' | 'all';
  branch?: string;
  version?: string;
  buildNumber?: string;
  bump?: SemverBump;
  notes?: string;
  dryRun?: boolean;
  cwd?: string;
}

export async function runBuildCommand(options: BuildCommandOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);
  const gitInfo = detectGitInfo(cwd);
  const envNames = Object.keys(config.environments);

  let envName = options.env;
  if (!envName) {
    const res = await p.select<string>({
      message: 'Select target environment:',
      options: envNames.map((name) => ({
        value: name,
        label: name,
        hint: config.environments[name].firebase_groups.join(', ') || undefined,
      })),
    });
    if (p.isCancel(res)) {
      p.cancel('Build cancelled.');
      process.exit(0);
    }
    envName = res;
  }

  // Validate environment exists in .mobship.yml
  getEnvironmentConfig(config, envName);

  let platform = options.platform;
  if (!platform) {
    if (config.project.platforms.length === 1) {
      platform = config.project.platforms[0];
    } else {
      const res = await p.select<'all' | 'android' | 'ios'>({
        message: 'Select target platform:',
        initialValue: 'all',
        options: [
          { value: 'all', label: 'All (Android + iOS)' },
          { value: 'android', label: 'Android only' },
          { value: 'ios', label: 'iOS only' },
        ],
      });
      if (p.isCancel(res)) {
        p.cancel('Build cancelled.');
        process.exit(0);
      }
      platform = res;
    }
  }

  const branch = options.branch ?? gitInfo.currentBranch ?? config.ci.default_branch;

  // Preview resolved version locally
  const versionPreview = resolveVersion(config, {
    cwd,
    envName,
    overrideVersion: options.version,
    overrideBuildNumber: options.buildNumber,
    bump: options.bump,
  });

  console.log(pc.bold('\nBuild Summary:'));
  console.log(`  Project  : ${pc.cyan(config.project.name)} (${config.project.type})`);
  console.log(`  CI       : ${pc.cyan(config.ci.provider)} (${config.ci.repository})`);
  console.log(`  Env      : ${pc.cyan(envName)}`);
  console.log(`  Platform : ${pc.cyan(platform)}`);
  console.log(`  Branch   : ${pc.cyan(branch)}`);
  console.log(`  Version  : ${pc.cyan(versionPreview.fullVersion)} (preview)`);
  if (options.notes) {
    console.log(`  Notes    : ${pc.dim(options.notes)}`);
  }
  console.log('');

  if (options.dryRun) {
    console.log(pc.yellow('Dry-run mode: CI pipeline was not triggered.'));
    return;
  }

  const { token } = resolveProviderToken(config.ci.provider, config.ci.host);
  if (!token) {
    throw new Error(
      `No ${config.ci.provider} token found. Run "mobship auth login" or set ${config.ci.provider === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'}.`,
    );
  }

  const provider = createCIProvider(config, token);
  const result = await provider.triggerBuild({
    branch,
    env: envName,
    platform,
    version: options.version,
    buildNumber: options.buildNumber,
    bump: options.bump,
    notes: options.notes,
  });

  console.log(pc.green(`✔ ${result.message}`));
  console.log(`  Pipeline URL: ${pc.underline(result.pipelineUrl)}\n`);
}
