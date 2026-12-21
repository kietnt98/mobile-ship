import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { formatChangelog, parseCommitSubject } from '../src/core/changelog/generator.js';
import { MobshipConfigSchema } from '../src/core/config/schema.js';
import { bumpSemver, resolveVersion } from '../src/core/versioning/resolver.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mobship-ver-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Dynamic Versioning Resolver', () => {
  it('resolves Flutter pubspec.yaml version + ci_run build number + env suffix', () => {
    const dir = createTempDir();
    fs.writeFileSync(path.join(dir, 'pubspec.yaml'), 'name: shop\nversion: 2.3.1+10\n');

    const config = MobshipConfigSchema.parse({
      project: { name: 'shop', type: 'flutter', platforms: ['android', 'ios'] },
      ci: { provider: 'github', repository: 'org/shop' },
      versioning: {
        version_strategy: 'project_file',
        build_number_strategy: 'ci_run',
        build_number_offset: 100,
      },
      environments: {
        uat: { version_suffix: '-uat' },
        prod: {},
      },
    });

    const uatVer = resolveVersion(config, {
      cwd: dir,
      envName: 'uat',
      envVars: { GITHUB_RUN_NUMBER: '42' },
    });
    expect(uatVer).toEqual({
      baseVersion: '2.3.1',
      versionName: '2.3.1-uat',
      buildNumber: '142',
      fullVersion: '2.3.1-uat+142',
    });

    const bumpedProd = resolveVersion(config, {
      cwd: dir,
      envName: 'prod',
      bump: 'minor',
      envVars: { CI_PIPELINE_IID: '7' },
    });
    expect(bumpedProd).toEqual({
      baseVersion: '2.4.0',
      versionName: '2.4.0',
      buildNumber: '107',
      fullVersion: '2.4.0+107',
    });
  });

  it('resolves Android build.gradle.kts versionName and versionCode', () => {
    const dir = createTempDir();
    fs.mkdirSync(path.join(dir, 'app'));
    fs.writeFileSync(
      path.join(dir, 'app', 'build.gradle.kts'),
      'android { defaultConfig { versionCode = 88\n versionName = "3.1.4" } }',
    );

    const config = MobshipConfigSchema.parse({
      project: { name: 'androidapp', type: 'android', platforms: ['android'] },
      ci: { provider: 'gitlab', repository: 'org/androidapp' },
      versioning: {
        version_strategy: 'project_file',
        build_number_strategy: 'project_file',
      },
      environments: { qa: {} },
    });

    const resolved = resolveVersion(config, { cwd: dir, envName: 'qa' });
    expect(resolved.fullVersion).toBe('3.1.4+88');
  });

  it('resolves version via custom_command returning JSON', () => {
    const dir = createTempDir();
    const config = MobshipConfigSchema.parse({
      project: { name: 'custom', type: 'ios', platforms: ['ios'] },
      ci: { provider: 'github', repository: 'org/custom' },
      versioning: {
        version_strategy: 'custom_command',
        build_number_strategy: 'custom_command',
        command: `node -e 'console.log(JSON.stringify({ versionName: "4.0.0", buildNumber: 555 }))'`,
      },
      environments: { sandbox: { version_suffix: '-sbx' } },
    });

    const resolved = resolveVersion(config, { cwd: dir, envName: 'sandbox' });
    expect(resolved.fullVersion).toBe('4.0.0-sbx+555');
  });

  it('bumps semver cleanly', () => {
    expect(bumpSemver('1.2.3', 'patch')).toBe('1.2.4');
    expect(bumpSemver('1.2.3', 'minor')).toBe('1.3.0');
    expect(bumpSemver('1.2.3', 'major')).toBe('2.0.0');
  });
});

describe('Changelog Generator', () => {
  it('parses conventional commits and groups release notes', () => {
    expect(parseCommitSubject('feat(auth): add biometric login')).toEqual({
      type: 'feat',
      scope: 'auth',
      description: 'add biometric login',
    });

    const formatted = formatChangelog([
      {
        hash: 'a1b2c3d',
        subject: 'feat(cart): support promo codes',
        author: 'Dev',
        type: 'feat',
        scope: 'cart',
        description: 'support promo codes',
      },
      {
        hash: 'e4f5g6h',
        subject: 'fix: crash on launch',
        author: 'Dev',
        type: 'fix',
        description: 'crash on launch',
      },
    ]);

    expect(formatted).toContain('✨ Features');
    expect(formatted).toContain('**cart**: support promo codes (a1b2c3d)');
    expect(formatted).toContain('🐛 Bug Fixes');
    expect(formatted).toContain('- crash on launch (e4f5g6h)');
  });
});
