import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { resolveProviderToken } from '../../core/auth/store.js';
import { loadConfig } from '../../core/config/loader.js';
import { detectGitInfo } from '../../core/detectors/git.js';
import {
  checkFirebasePreFlight,
  extractProjectNumberFromAppId,
} from '../../core/firebase/validator.js';
import { createCIProvider } from '../../providers/ci/factory.js';
import { dispatchNotifications } from '../../providers/notify/dispatcher.js';
import { getRequiredSecrets } from '../../templates/secrets-checklist.js';

export async function runDoctorCommand(options: {
  testNotify?: boolean;
  firebaseSa?: string;
  firebaseAppId?: string;
  cwd?: string;
} = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  console.log(pc.bold('\n🩺 Mobship Doctor\n'));

  // 1. Check .mobship.yml
  let config;
  try {
    config = loadConfig(cwd);
    console.log(
      pc.green(`✔ .mobship.yml valid`) +
        pc.dim(
          ` (${config.project.name}, ${config.project.type}, ${Object.keys(config.environments).length} envs)`,
        ),
    );
  } catch (err) {
    console.error(pc.red(`✖ .mobship.yml error: ${err instanceof Error ? err.message : String(err)}`));
    process.exitCode = 1;
    return;
  }

  // 2. Check Git repo
  const git = detectGitInfo(cwd);
  if (git.isGitRepo) {
    console.log(pc.green(`✔ Git repository detected`) + pc.dim(` (branch: ${git.currentBranch})`));
  } else {
    console.log(pc.yellow(`⚠ Not inside a Git repository`));
  }

  // 3. Check CI files & Fastlane
  const ciFile =
    config.ci.provider === 'github'
      ? '.github/workflows/mobship-build.yml'
      : '.mobship/gitlab-ci.yml';
  if (fs.existsSync(path.join(cwd, ciFile))) {
    console.log(pc.green(`✔ CI pipeline file exists (${ciFile})`));
  } else {
    console.log(pc.red(`✖ Missing CI pipeline file (${ciFile}). Run "mobship init".`));
  }

  if (fs.existsSync(path.join(cwd, 'fastlane/Fastfile'))) {
    console.log(pc.green(`✔ Fastlane setup exists (fastlane/Fastfile)`));
  } else {
    console.log(pc.red(`✖ Missing fastlane/Fastfile. Run "mobship init".`));
  }

  // 4. Check Auth & CI Secrets
  const { token, source } = resolveProviderToken(config.ci.provider, config.ci.host);
  if (!token) {
    console.log(
      pc.yellow(
        `⚠ Not authenticated with ${config.ci.provider}. Run "mobship auth login" to check/upload CI secrets and trigger builds.`,
      ),
    );
  } else {
    console.log(pc.green(`✔ Authenticated with ${config.ci.provider}`) + pc.dim(` (${source})`));
    try {
      const provider = createCIProvider(config, token);
      const existing = new Set(await provider.listSecrets());
      const required = getRequiredSecrets(config).filter((s) => s.required);
      const missing = required.filter((s) => !existing.has(s.name));
      if (missing.length === 0) {
        console.log(pc.green(`✔ All ${required.length} required CI secrets are configured`));
      } else {
        console.log(
          pc.yellow(
            `⚠ Missing ${missing.length}/${required.length} required CI secrets: ${missing.map((m) => m.name).join(', ')}`,
          ),
        );
        console.log(pc.dim(`  Run "mobship secrets setup" to configure them.`));
      }
    } catch (err) {
      console.log(
        pc.yellow(
          `⚠ Could not verify remote CI secrets: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
  }

  // 5. Optional Firebase App Distribution Pre-Flight Check
  const saSource =
    options.firebaseSa ??
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON ??
    process.env.GOOGLE_APPLICATION_CREDENTIALS;

  if (saSource) {
    let saRaw = saSource;
    const resolvedSaPath = path.resolve(cwd, saSource);
    if (fs.existsSync(resolvedSaPath) && fs.statSync(resolvedSaPath).isFile()) {
      saRaw = fs.readFileSync(resolvedSaPath, 'utf-8');
    }

    const firstAppId =
      options.firebaseAppId ??
      Object.values(config.environments)
        .map((e) => e.firebase_android_app_id ?? e.firebase_ios_app_id)
        .find(Boolean);

    const projectNumber = firstAppId ? extractProjectNumberFromAppId(firstAppId) : null;
    const allGroups = Array.from(
      new Set(Object.values(config.environments).flatMap((e) => e.firebase_groups)),
    );

    if (!projectNumber) {
      console.log(
        pc.yellow(
          '⚠ Skipping Firebase API group check: pass --firebase-app-id "1:<projectNumber>:android:..." to verify IAM permissions & tester groups.',
        ),
      );
    } else {
      const fbResult = await checkFirebasePreFlight({
        serviceAccountRaw: saRaw,
        projectNumber,
        expectedGroups: allGroups,
      });
      if (fbResult.ok) {
        console.log(
          pc.green(`✔ Firebase App Distribution pre-flight passed`) +
            pc.dim(` (project: ${fbResult.projectId}, groups: ${fbResult.existingGroups.join(', ')})`),
        );
      } else {
        console.log(pc.red(`✖ Firebase pre-flight failed: ${fbResult.error}`));
        process.exitCode = 1;
      }
    }
  }

  // 6. Optional test notification
  if (options.testNotify) {
    console.log('\nSending test notification...');
    const results = await dispatchNotifications(config, {
      projectName: config.project.name,
      env: Object.keys(config.environments)[0] ?? 'test',
      platform: config.project.platforms.join(', '),
      versionName: '0.0.0-test',
      buildNumber: '1',
      status: 'success',
      branch: git.currentBranch,
      releaseNotes: 'Test notification from `mobship doctor --test-notify`',
    });
    for (const r of results) {
      if (r.sent) {
        console.log(pc.green(`✔ Test notification sent to ${r.channel}`));
      } else {
        console.error(pc.red(`✖ ${r.channel} failed: ${r.error}`));
      }
    }
  }

  console.log('');
}
