import * as p from '@clack/prompts';
import pc from 'picocolors';
import { resolveProviderToken } from '../../core/auth/store.js';
import { loadConfig } from '../../core/config/loader.js';
import { detectGitInfo } from '../../core/detectors/git.js';
import { createBuildRegistry } from '../../core/registry/registry.js';
import { createCIProvider } from '../../providers/ci/factory.js';

export interface ReleaseCommandOptions {
  buildId?: string;
  store?: 'google-play' | 'app-store' | 'both';
  track?: string;
  rollout?: string;
  iosDestination?: 'testflight' | 'appstore';
  branch?: string;
  notes?: string;
  dryRun?: boolean;
  cwd?: string;
}

export async function runReleaseCommand(options: ReleaseCommandOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);
  const gitInfo = detectGitInfo(cwd);
  const { token } = resolveProviderToken(config.ci.provider, config.ci.host);

  if (!token) {
    throw new Error(
      `No ${config.ci.provider} token found. Run "mobship auth login" or set ${config.ci.provider === 'github' ? 'GITHUB_TOKEN' : 'GITLAB_TOKEN'} first.`,
    );
  }

  let buildId = options.buildId;
  if (!buildId) {
    const registry = createBuildRegistry(config, token);
    const builds = await registry.listBuilds(20);
    if (builds.length === 0) {
      throw new Error(
        `No previous builds found in ${config.ci.provider} Build Registry (${config.ci.repository}). Run "mobship build" first.`,
      );
    }

    const selected = await p.select<string>({
      message: 'Select a previous build to promote to Store:',
      options: builds.map((b) => {
        const platforms = Array.from(new Set(b.artifacts.map((a) => a.platform)))
          .filter((pl) => pl !== 'unknown')
          .join(', ');
        return {
          value: b.buildId,
          label: `[${b.env}] ${b.versionName} (${b.buildNumber})`,
          hint: `${platforms || 'artifacts'} · ${b.createdAt.slice(0, 10)}`,
        };
      }),
    });
    if (p.isCancel(selected)) {
      p.cancel('Release cancelled.');
      process.exit(0);
    }
    buildId = selected;
  }

  const hasAndroid = config.project.platforms.includes('android');
  const hasIos = config.project.platforms.includes('ios');

  let store = options.store;
  if (!store) {
    if (hasAndroid && !hasIos) {
      store = 'google-play';
    } else if (hasIos && !hasAndroid) {
      store = 'app-store';
    } else {
      const selectedStore = await p.select<'google-play' | 'app-store' | 'both'>({
        message: 'Select target store:',
        options: [
          { value: 'both', label: 'Both Google Play & Apple App Store' },
          { value: 'google-play', label: 'Google Play only' },
          { value: 'app-store', label: 'Apple App Store / TestFlight only' },
        ],
      });
      if (p.isCancel(selectedStore)) {
        p.cancel('Release cancelled.');
        process.exit(0);
      }
      store = selectedStore;
    }
  }

  let playTrack = options.track ?? config.stores?.android?.default_track ?? 'internal';
  const playRollout = options.rollout ?? '1.0';
  let iosDestination = options.iosDestination ?? 'testflight';

  if (!options.track && (store === 'google-play' || store === 'both') && !options.buildId) {
    const selectedTrack = await p.select<string>({
      message: 'Select Google Play track:',
      initialValue: playTrack,
      options: [
        { value: 'internal', label: 'Internal testing' },
        { value: 'alpha', label: 'Closed testing (alpha)' },
        { value: 'beta', label: 'Open testing (beta)' },
        { value: 'production', label: 'Production' },
      ],
    });
    if (p.isCancel(selectedTrack)) {
      p.cancel('Release cancelled.');
      process.exit(0);
    }
    playTrack = selectedTrack;
  }

  if (!options.iosDestination && (store === 'app-store' || store === 'both') && !options.buildId) {
    const selectedDest = await p.select<'testflight' | 'appstore'>({
      message: 'Select Apple App Store destination:',
      initialValue: 'testflight',
      options: [
        { value: 'testflight', label: 'TestFlight' },
        { value: 'appstore', label: 'App Store (Submit for Review)' },
      ],
    });
    if (p.isCancel(selectedDest)) {
      p.cancel('Release cancelled.');
      process.exit(0);
    }
    iosDestination = selectedDest;
  }

  const branch = options.branch ?? gitInfo.currentBranch ?? config.ci.default_branch;

  console.log(pc.bold('\nStore Release Summary:'));
  console.log(`  Project : ${pc.cyan(config.project.name)}`);
  console.log(`  Build ID: ${pc.cyan(buildId)}`);
  console.log(`  Store   : ${pc.cyan(store)}`);
  if (store === 'google-play' || store === 'both') {
    console.log(`  Play    : ${pc.cyan(`track=${playTrack}, rollout=${playRollout}`)}`);
  }
  if (store === 'app-store' || store === 'both') {
    console.log(`  Apple   : ${pc.cyan(iosDestination)}`);
  }
  console.log(`  Branch  : ${pc.cyan(branch)}\n`);

  if (options.dryRun) {
    console.log(pc.yellow('Dry-run mode: release pipeline was not triggered.'));
    return;
  }

  const provider = createCIProvider(config, token);
  const result = await provider.triggerRelease({
    branch,
    buildId,
    store,
    playTrack,
    playRollout,
    iosDestination,
    notes: options.notes,
  });

  console.log(pc.green(`✔ ${result.message}`));
  console.log(`  Pipeline URL: ${pc.underline(result.pipelineUrl)}\n`);
}
