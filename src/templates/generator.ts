import fs from 'node:fs';
import path from 'node:path';
import type { MobshipConfig } from '../core/config/schema.js';
import { renderFastfile, renderGemfile, renderPluginfile } from './fastlane.js';
import {
  renderGitHubBuildWorkflow,
  renderGitHubReleaseWorkflow,
  renderGitHubReviewTrackerWorkflow,
} from './github.js';
import { renderGitLabCiConfig, renderGitLabRootInclude } from './gitlab.js';
import { renderSecretsChecklist } from './secrets-checklist.js';

export interface GeneratedFile {
  relativePath: string;
  content: string;
  action: 'created' | 'updated' | 'skipped';
}

export function generateProjectFiles(
  config: MobshipConfig,
  cwd = process.cwd(),
  options: { dryRun?: boolean } = {},
): GeneratedFile[] {
  const filesToWrite: Array<{ relativePath: string; content: string; appendIfMissing?: boolean }> = [];

  // 1. CI Workflow files
  if (config.ci.provider === 'github') {
    filesToWrite.push(
      {
        relativePath: '.github/workflows/mobship-build.yml',
        content: renderGitHubBuildWorkflow(config),
      },
      {
        relativePath: '.github/workflows/mobship-release.yml',
        content: renderGitHubReleaseWorkflow(config),
      },
      {
        relativePath: '.github/workflows/mobship-review-tracker.yml',
        content: renderGitHubReviewTrackerWorkflow(config),
      },
    );
  } else if (config.ci.provider === 'gitlab') {
    filesToWrite.push({
      relativePath: '.mobship/gitlab-ci.yml',
      content: renderGitLabCiConfig(config),
    });
    filesToWrite.push({
      relativePath: '.gitlab-ci.yml',
      content: renderGitLabRootInclude(),
      appendIfMissing: true,
    });
  }

  // 2. Fastlane files
  filesToWrite.push(
    {
      relativePath: 'Gemfile',
      content: renderGemfile(),
      appendIfMissing: true,
    },
    {
      relativePath: 'fastlane/Pluginfile',
      content: renderPluginfile(),
    },
    {
      relativePath: 'fastlane/Fastfile',
      content: renderFastfile(config),
    },
  );

  // 3. Secrets checklist
  filesToWrite.push({
    relativePath: '.mobship/secrets-checklist.md',
    content: renderSecretsChecklist(config),
  });

  const results: GeneratedFile[] = [];

  for (const file of filesToWrite) {
    const absPath = path.join(cwd, file.relativePath);
    const exists = fs.existsSync(absPath);

    if (file.appendIfMissing && exists) {
      const existing = fs.readFileSync(absPath, 'utf-8');
      if (file.relativePath === '.gitlab-ci.yml' && !existing.includes('.mobship/gitlab-ci.yml')) {
        if (!options.dryRun) {
          fs.writeFileSync(
            absPath,
            `${existing.trimEnd()}\n\n${file.content}`,
            'utf-8',
          );
        }
        results.push({ relativePath: file.relativePath, content: file.content, action: 'updated' });
      } else {
        results.push({ relativePath: file.relativePath, content: file.content, action: 'skipped' });
      }
      continue;
    }

    if (!options.dryRun) {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, file.content, 'utf-8');
    }

    results.push({
      relativePath: file.relativePath,
      content: file.content,
      action: exists ? 'updated' : 'created',
    });
  }

  return results;
}
