import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveBuildContext } from '../src/cli/commands/resolve-build.js';
import { saveConfig } from '../src/core/config/loader.js';
import { MobshipConfigSchema } from '../src/core/config/schema.js';
import { generateProjectFiles } from '../src/templates/generator.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mobship-e2e-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Template Generation & E2E Resolve', () => {
  it('generates valid GitHub Actions YAML & Fastlane files for Flutter with custom envs', () => {
    const dir = createTempDir();
    fs.writeFileSync(path.join(dir, 'pubspec.yaml'), 'name: finapp\nversion: 1.4.0+12\n');

    const config = MobshipConfigSchema.parse({
      project: { name: 'finapp', type: 'flutter', platforms: ['android', 'ios'] },
      ci: { provider: 'github', repository: 'acme/finapp' },
      environments: {
        dev: { android_flavor: 'dev', ios_scheme: 'dev', version_suffix: '-dev', firebase_groups: ['devs'] },
        qa: { android_flavor: 'qa', ios_scheme: 'qa', version_suffix: '-qa', firebase_groups: ['qa'] },
        uat: { android_flavor: 'uat', ios_scheme: 'uat', version_suffix: '-uat', firebase_groups: ['uat'] },
        prod: { android_flavor: 'prod', ios_scheme: 'prod', firebase_groups: ['stakeholders'] },
      },
      notifications: {
        telegram: { enabled: true },
        discord: { enabled: true },
      },
    });

    saveConfig(config, dir);
    const files = generateProjectFiles(config, dir);

    const workflowFile = files.find((f) => f.relativePath === '.github/workflows/mobship-build.yml');
    expect(workflowFile).toBeDefined();

    // Validate generated GitHub Actions YAML parses cleanly
    const parsedYaml = YAML.parse(workflowFile!.content) as Record<string, unknown>;
    expect(parsedYaml.name).toBe('Mobship Build & Distribute');
    expect(parsedYaml.jobs).toBeDefined();

    // Validate Fastlane & secrets checklist exist
    const fastfilePath = path.join(dir, 'fastlane/Fastfile');
    expect(fs.existsSync(fastfilePath)).toBe(true);
    const fastfileContent = fs.readFileSync(fastfilePath, 'utf-8');
    expect(fastfileContent).toContain('setup_ci if is_ci');
    expect(fastfileContent).toContain('match(');
    expect(fs.existsSync(path.join(dir, '.mobship/secrets-checklist.md'))).toBe(true);

    // Validate dynamic resolveBuildContext for custom "uat" environment
    const resolved = resolveBuildContext({
      cwd: dir,
      env: 'uat',
      notes: 'Custom UAT release notes',
    });
    expect(resolved.env).toBe('uat');
    expect(resolved.version_name).toBe('1.4.0-uat');
    expect(resolved.android_flavor).toBe('uat');
    expect(resolved.firebase_groups).toBe('uat');
    expect(resolved.firebase_android_app_id_env).toBe('FIREBASE_ANDROID_APP_ID_UAT');
    expect(resolved.release_notes).toBe('Custom UAT release notes');
  });

  it('generates valid GitLab CI YAML for Android Native', () => {
    const dir = createTempDir();
    const config = MobshipConfigSchema.parse({
      project: { name: 'driver', type: 'android', platforms: ['android'] },
      ci: { provider: 'gitlab', repository: 'acme/driver' },
      environments: {
        sandbox: { android_flavor: 'sandbox', firebase_groups: ['internal'] },
        production: { android_flavor: 'prod', firebase_groups: ['beta'] },
      },
      notifications: {
        telegram: { enabled: true },
        discord: { enabled: false },
      },
    });

    saveConfig(config, dir);
    const files = generateProjectFiles(config, dir);

    const gitlabFile = files.find((f) => f.relativePath === '.mobship/gitlab-ci.yml');
    expect(gitlabFile).toBeDefined();
    const parsedGitLab = YAML.parse(gitlabFile!.content) as Record<string, unknown>;
    expect(parsedGitLab.stages).toEqual(['resolve', 'build', 'notify']);
    expect(fs.readFileSync(path.join(dir, '.gitlab-ci.yml'), 'utf-8')).toContain(
      '.mobship/gitlab-ci.yml',
    );
  });
});
