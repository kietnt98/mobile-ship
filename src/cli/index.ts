#!/usr/bin/env node
import { Command } from 'commander';
import pc from 'picocolors';
import { runAuthLoginCommand, runAuthStatusCommand } from './commands/auth.js';
import {
  runBotInitCommand,
  runBotStartCommand,
  runBotWebhookCommand,
} from './commands/bot.js';
import { runBuildCommand } from './commands/build.js';
import { runDoctorCommand } from './commands/doctor.js';
import { runEnvAddCommand, runEnvListCommand, runEnvRemoveCommand } from './commands/env.js';
import { runInitCommand } from './commands/init.js';
import { runNotifyCommand } from './commands/notify.js';
import { runReleaseCommand } from './commands/release.js';
import { runResolveBuildCommand } from './commands/resolve-build.js';
import {
  runSecretsListCommand,
  runSecretsSetCommand,
  runSecretsSetupCommand,
} from './commands/secrets.js';
import { runStatusCommand } from './commands/status.js';
import { runTrackReviewCommand } from './commands/track-review.js';
import type { CIProviderType } from '../core/config/schema.js';
import type { SemverBump } from '../core/versioning/resolver.js';
import type { NotificationStatus } from '../providers/notify/types.js';

const program = new Command();

program
  .name('mobship')
  .description(
    'Mobile CI/CD Automation CLI — Build, distribute to Firebase App Distribution, and notify Telegram/Discord across GitHub Actions & GitLab CI',
  )
  .version('0.1.1', '-V, --cli-version', 'output the CLI version');

program
  .command('init')
  .description('Initialize .mobship.yml, CI pipelines, and Fastlane files in a mobile repository')
  .option('-y, --yes', 'Use auto-detected defaults without interactive prompts')
  .action(async (opts: { yes?: boolean }) => {
    await runInitCommand({ yes: opts.yes });
  });

const envCmd = program.command('env').description('Manage dynamic environments in .mobship.yml');

envCmd
  .command('list')
  .description('List all configured environments')
  .action(() => {
    runEnvListCommand();
  });

envCmd
  .command('add [name]')
  .description('Add a new custom environment and update CI templates')
  .option('--flavor <flavor>', 'Android flavor name')
  .option('--scheme <scheme>', 'iOS scheme name')
  .option('--suffix <suffix>', 'Optional version suffix (e.g. -uat)')
  .option('--groups <groups>', 'Comma-separated Firebase tester groups')
  .action(async (name: string | undefined, opts) => {
    await runEnvAddCommand(name, opts);
  });

envCmd
  .command('remove <name>')
  .description('Remove an environment from .mobship.yml')
  .action((name: string) => {
    runEnvRemoveCommand(name);
  });

const authCmd = program.command('auth').description('Manage GitHub / GitLab authentication tokens');

authCmd
  .command('login')
  .description('Save a GitHub or GitLab (SaaS / Enterprise) personal access token locally')
  .option('--provider <provider>', 'CI provider (github | gitlab)')
  .option('--host <url>', 'Self-hosted GitLab/GitHub Enterprise URL (e.g. https://git.company.com)')
  .option('--token <token>', 'Personal access token')
  .action(async (opts: { provider?: CIProviderType; host?: string; token?: string }) => {
    await runAuthLoginCommand(opts);
  });

authCmd
  .command('status')
  .description('Show current GitHub & GitLab authentication status')
  .action(() => {
    runAuthStatusCommand();
  });

const secretsCmd = program
  .command('secrets')
  .description('Check and upload Firebase / Bot / Signing secrets to GitHub or GitLab CI');

secretsCmd
  .command('list')
  .description('List required secrets and check their status on CI')
  .action(async () => {
    await runSecretsListCommand();
  });

secretsCmd
  .command('setup')
  .description('Interactively configure and upload secrets to GitHub Actions or GitLab CI')
  .action(async () => {
    await runSecretsSetupCommand();
  });

secretsCmd
  .command('set <name> <valueOrFile>')
  .description('Set or overwrite a single CI secret directly (accepts a value or local file path)')
  .option('--base64', 'Base64-encode file content before uploading')
  .action(async (name: string, valueOrFile: string, opts: { base64?: boolean }) => {
    await runSecretsSetCommand(name, valueOrFile, { base64: opts.base64 });
  });

program
  .command('build')
  .description('Trigger a CI build -> Firebase App Distribution -> Telegram/Discord release notes')
  .option('-e, --env <env>', 'Target environment defined in .mobship.yml')
  .option('-p, --platform <platform>', 'Target platform (all | android | ios)')
  .option('-b, --branch <branch>', 'Git branch to build')
  .option('-v, --version <version>', 'Override version name (e.g. 2.1.0)')
  .option('--build-number <number>', 'Override build number')
  .option('--bump <type>', 'Bump semver (patch | minor | major)')
  .option('-n, --notes <notes>', 'Custom release notes (defaults to git changelog)')
  .option('--dry-run', 'Preview build summary without triggering CI')
  .action(async (opts) => {
    await runBuildCommand({
      env: opts.env,
      platform: opts.platform,
      branch: opts.branch,
      version: opts.version,
      buildNumber: opts.buildNumber,
      bump: opts.bump as SemverBump | undefined,
      notes: opts.notes,
      dryRun: opts.dryRun,
    });
  });

program
  .command('release')
  .description('Promote a previous build from Build Registry to Google Play / Apple App Store')
  .option('--build-id <id>', 'Build ID from Build Registry (e.g. prod/1.2.0+45)')
  .option('-s, --store <store>', 'Target store (google-play | app-store | both)')
  .option('--track <track>', 'Google Play track (internal | alpha | beta | production)')
  .option('--rollout <fraction>', 'Google Play rollout fraction (e.g. 0.1, 1.0)')
  .option('--ios-destination <dest>', 'Apple destination (testflight | appstore)')
  .option('-b, --branch <branch>', 'Git branch running the release workflow')
  .option('-n, --notes <notes>', 'Optional store release notes')
  .option('--dry-run', 'Preview release summary without triggering CI')
  .action(async (opts) => {
    await runReleaseCommand({
      buildId: opts.buildId,
      store: opts.store,
      track: opts.track,
      rollout: opts.rollout,
      iosDestination: opts.iosDestination,
      branch: opts.branch,
      notes: opts.notes,
      dryRun: opts.dryRun,
    });
  });

program
  .command('track-review')
  .description('Poll App Store Connect & Google Play review statuses and notify Telegram/Discord on changes')
  .option('--state-file <path>', 'Path to review state JSON file (default: .mobship/review-state.json)')
  .option('--notify', 'Send Telegram / Discord notifications when status changes')
  .action(async (opts: { stateFile?: string; notify?: boolean }) => {
    await runTrackReviewCommand({
      stateFile: opts.stateFile,
      notify: opts.notify,
    });
  });

program
  .command('status')
  .description('Show recent CI pipeline runs, builds in registry, and latest store review status')
  .action(async () => {
    await runStatusCommand();
  });

program
  .command('resolve-build')
  .description('[CI Helper] Resolve dynamic environment config, dynamic version, and git changelog')
  .requiredOption('-e, --env <env>', 'Target environment name')
  .option('-v, --version <version>', 'Optional version override')
  .option('--build-number <number>', 'Optional build number override')
  .option('--bump <type>', 'Optional semver bump (patch | minor | major)')
  .option('-n, --notes <notes>', 'Optional custom release notes')
  .option('--output-github', 'Write resolved values to GITHUB_OUTPUT')
  .option('--output-dotenv <file>', 'Write resolved values to a dotenv file (for GitLab CI)')
  .option('--json', 'Print resolved values as JSON')
  .action((opts) => {
    runResolveBuildCommand({
      env: opts.env,
      version: opts.version,
      buildNumber: opts.buildNumber,
      bump: opts.bump,
      notes: opts.notes,
      outputGithub: opts.outputGithub,
      outputDotenv: opts.outputDotenv,
      json: opts.json,
    });
  });

program
  .command('notify')
  .description('[CI Helper] Send build notification & release notes to Telegram / Discord')
  .requiredOption('--status <status>', 'Build status (success | failure | started)')
  .requiredOption('-e, --env <env>', 'Environment name')
  .requiredOption('-p, --platform <platform>', 'Platform name')
  .requiredOption('-v, --version <version>', 'Version name')
  .requiredOption('--build-number <number>', 'Build number')
  .option('--branch <branch>', 'Git branch')
  .option('--commit <sha>', 'Git commit SHA')
  .option('--notes <notes>', 'Release notes (or MOBSHIP_RELEASE_NOTES env var)')
  .option('--firebase-url <url>', 'Firebase App Distribution release URL')
  .option('--pipeline-url <url>', 'CI pipeline URL')
  .option('--error <message>', 'Error message if build failed')
  .action(async (opts) => {
    await runNotifyCommand({
      status: opts.status as NotificationStatus,
      env: opts.env,
      platform: opts.platform,
      version: opts.version,
      buildNumber: opts.buildNumber,
      branch: opts.branch,
      commit: opts.commit,
      notes: opts.notes,
      firebaseUrl: opts.firebaseUrl,
      pipelineUrl: opts.pipelineUrl,
      error: opts.error,
    });
  });

const botCmd = program
  .command('bot')
  .description('Run ChatOps bot to trigger builds from Telegram / Discord messages');

botCmd
  .command('init')
  .description('Generate 24/7 deployment files (Cloudflare Workers free tier and/or Docker)')
  .option('-t, --target <target>', 'Deploy target (cloudflare | docker | both)')
  .action(async (opts: { target?: 'cloudflare' | 'docker' | 'both' }) => {
    await runBotInitCommand({ target: opts.target });
  });

botCmd
  .command('start')
  .description('Start Telegram long-polling and/or Discord Gateway bot (no public HTTPS domain needed)')
  .option('--telegram-only', 'Only start Telegram bot listener')
  .option('--discord-only', 'Only start Discord bot listener')
  .option('-c, --config <file>', 'Path to multi-project mobship-bot.yml config')
  .action(async (opts: { telegramOnly?: boolean; discordOnly?: boolean; config?: string }) => {
    await runBotStartCommand({
      telegramOnly: opts.telegramOnly,
      discordOnly: opts.discordOnly,
      configFile: opts.config,
    });
  });

botCmd
  .command('webhook')
  .description('Start HTTP webhook server for Telegram / Discord ChatOps (for VPS, Docker, reverse proxy)')
  .option('-p, --port <port>', 'Port to listen on (default: 3000)', (v) => Number.parseInt(v, 10))
  .option('--host <host>', 'Host interface to bind (default: 0.0.0.0)')
  .option('-c, --config <file>', 'Path to multi-project mobship-bot.yml config')
  .action(async (opts: { port?: number; host?: string; config?: string }) => {
    await runBotWebhookCommand({
      port: opts.port,
      host: opts.host,
      configFile: opts.config,
    });
  });

program
  .command('doctor')
  .description('Validate .mobship.yml, CI files, authentication, secrets, Firebase pre-flight, and test notifications')
  .option('--test-notify', 'Send a test notification to configured Telegram/Discord channels')
  .option('--firebase-sa <path>', 'Path to Firebase Service Account JSON for pre-flight IAM & group check')
  .option('--firebase-app-id <appId>', 'Firebase App ID (1:<projectNumber>:android:...) for pre-flight check')
  .action(
    async (opts: { testNotify?: boolean; firebaseSa?: string; firebaseAppId?: string }) => {
      await runDoctorCommand({
        testNotify: opts.testNotify,
        firebaseSa: opts.firebaseSa,
        firebaseAppId: opts.firebaseAppId,
      });
    },
  );

program.parseAsync(process.argv).catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(pc.red(`\n✖ Error: ${msg}\n`));
  process.exit(1);
});
