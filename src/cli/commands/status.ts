import path from 'node:path';
import pc from 'picocolors';
import { resolveProviderToken } from '../../core/auth/store.js';
import { loadConfig } from '../../core/config/loader.js';
import { createBuildRegistry } from '../../core/registry/registry.js';
import { loadReviewState } from '../../core/store/review-state.js';
import { createCIProvider } from '../../providers/ci/factory.js';

export async function runStatusCommand(options: { cwd?: string } = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);
  const { token } = resolveProviderToken(config.ci.provider, config.ci.host);

  console.log(pc.bold(`\n📊 Mobship Status — ${config.project.name} (${config.ci.repository})\n`));

  if (token) {
    try {
      const ci = createCIProvider(config, token);
      const runs = await ci.getRecentRuns(5);
      console.log(pc.bold('Recent CI Pipelines:'));
      if (runs.length === 0) {
        console.log(pc.dim('  (no runs found)'));
      } else {
        for (const r of runs) {
          const icon =
            r.conclusion === 'success' || r.status === 'success'
              ? pc.green('✔')
              : r.conclusion === 'failure' || r.status === 'failed'
                ? pc.red('✖')
                : pc.yellow('⏳');
          console.log(`  ${icon} #${r.id} [${r.branch}] ${r.status}${r.conclusion ? ` (${r.conclusion})` : ''} — ${pc.dim(r.url)}`);
        }
      }

      const registry = createBuildRegistry(config, token);
      const builds = await registry.listBuilds(5);
      console.log(pc.bold('\nRecent Builds in Registry:'));
      if (builds.length === 0) {
        console.log(pc.dim('  (no builds recorded yet)'));
      } else {
        for (const b of builds) {
          console.log(`  • ${pc.cyan(b.buildId)} — ${b.versionName} (${b.buildNumber}) [${b.createdAt.slice(0, 10)}]`);
        }
      }
    } catch (err) {
      console.log(pc.yellow(`⚠ Could not fetch CI status: ${err instanceof Error ? err.message : String(err)}`));
    }
  } else {
    console.log(pc.yellow(`⚠ Not authenticated with ${config.ci.provider}. Run "mobship auth login" to view CI pipelines.`));
  }

  const reviewState = loadReviewState(path.resolve(cwd, '.mobship/review-state.json'));
  const entries = Object.values(reviewState.entries);
  console.log(pc.bold('\nLatest Tracked Store Reviews:'));
  if (entries.length === 0) {
    console.log(pc.dim('  (no review state cached locally — run "mobship track-review")'));
  } else {
    for (const s of entries) {
      console.log(`  • ${pc.cyan(s.store)}${s.track ? ` [${s.track}]` : ''} ${s.versionName} -> ${pc.bold(s.rawStatus)}`);
    }
  }
  console.log('');
}
