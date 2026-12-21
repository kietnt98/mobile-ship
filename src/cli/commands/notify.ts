import pc from 'picocolors';
import { loadConfig } from '../../core/config/loader.js';
import { dispatchNotifications } from '../../providers/notify/dispatcher.js';
import type { NotificationStatus } from '../../providers/notify/types.js';

export interface NotifyCommandOptions {
  status: NotificationStatus;
  env: string;
  platform: string;
  version: string;
  buildNumber: string;
  branch?: string;
  commit?: string;
  notes?: string;
  firebaseUrl?: string;
  pipelineUrl?: string;
  error?: string;
  cwd?: string;
}

export async function runNotifyCommand(options: NotifyCommandOptions): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);

  const rawNotes = options.notes ?? process.env.MOBSHIP_RELEASE_NOTES ?? '';
  const releaseNotes = rawNotes.replace(/\\n/g, '\n');

  const results = await dispatchNotifications(config, {
    projectName: config.project.name,
    env: options.env,
    platform: options.platform,
    versionName: options.version,
    buildNumber: options.buildNumber,
    status: options.status,
    branch: options.branch,
    commitSha: options.commit ? options.commit.slice(0, 7) : undefined,
    releaseNotes: releaseNotes || undefined,
    firebaseUrl: options.firebaseUrl,
    pipelineUrl: options.pipelineUrl,
    errorMessage: options.error,
  });

  if (results.length === 0) {
    console.log(pc.yellow('No notification channels enabled in .mobship.yml.'));
    return;
  }

  let hasFailure = false;
  for (const res of results) {
    if (res.sent) {
      console.log(pc.green(`✔ Sent notification to ${res.channel}`));
    } else {
      hasFailure = true;
      console.error(pc.red(`✖ Failed to send notification to ${res.channel}: ${res.error}`));
    }
  }

  if (hasFailure) {
    process.exitCode = 1;
  }
}
