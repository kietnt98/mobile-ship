import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getEnvironmentConfig, loadConfig, saveConfig } from '../src/core/config/loader.js';
import { MobshipConfigSchema } from '../src/core/config/schema.js';
import { parseGitRemoteUrl } from '../src/core/detectors/git.js';
import { detectProject } from '../src/core/detectors/project.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mobship-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Config Schema & Loader', () => {
  it('supports arbitrary dynamic environments', () => {
    const dir = createTempDir();
    const config = MobshipConfigSchema.parse({
      project: { name: 'superapp', type: 'flutter', platforms: ['android', 'ios'] },
      ci: { provider: 'github', repository: 'acme/superapp' },
      environments: {
        dev: { android_flavor: 'dev', firebase_groups: ['devs'] },
        qa: { android_flavor: 'qa', firebase_groups: ['qa'] },
        uat: { android_flavor: 'uat', version_suffix: '-uat', firebase_groups: ['uat'] },
        'client-alpha': { android_flavor: 'alpha', firebase_groups: ['alpha-testers'] },
        prod: { android_flavor: 'prod', promotable_to_store: true },
      },
    });

    saveConfig(config, dir);
    const loaded = loadConfig(dir);

    expect(Object.keys(loaded.environments)).toEqual(['dev', 'qa', 'uat', 'client-alpha', 'prod']);
    expect(getEnvironmentConfig(loaded, 'client-alpha').env.android_flavor).toBe('alpha');
    expect(() => getEnvironmentConfig(loaded, 'nonexistent')).toThrow(/Available environments/);
  });

  it('rejects empty environments map', () => {
    const result = MobshipConfigSchema.safeParse({
      project: { name: 'app', type: 'android', platforms: ['android'] },
      ci: { provider: 'gitlab', repository: 'org/app' },
      environments: {},
    });
    expect(result.success).toBe(false);
  });
});

describe('Project Detector', () => {
  it('detects Flutter project with android & ios folders', () => {
    const dir = createTempDir();
    fs.writeFileSync(path.join(dir, 'pubspec.yaml'), 'name: my_flutter_app\nversion: 1.2.3+4\n');
    fs.mkdirSync(path.join(dir, 'android'));
    fs.mkdirSync(path.join(dir, 'ios'));

    const detected = detectProject(dir);
    expect(detected.type).toBe('flutter');
    expect(detected.name).toBe('my_flutter_app');
    expect(detected.platforms).toEqual(['android', 'ios']);
  });

  it('detects Android Native project', () => {
    const dir = createTempDir();
    fs.writeFileSync(path.join(dir, 'settings.gradle.kts'), 'rootProject.name = "Demo"');

    const detected = detectProject(dir);
    expect(detected.type).toBe('android');
    expect(detected.platforms).toEqual(['android']);
  });

  it('detects iOS Native project', () => {
    const dir = createTempDir();
    fs.mkdirSync(path.join(dir, 'MyApp.xcodeproj'));

    const detected = detectProject(dir);
    expect(detected.type).toBe('ios');
    expect(detected.platforms).toEqual(['ios']);
  });
});

describe('Git Remote Parser', () => {
  it('parses GitHub SSH and HTTPS remotes', () => {
    expect(parseGitRemoteUrl('git@github.com:org/mobile-app.git')).toEqual({
      provider: 'github',
      repository: 'org/mobile-app',
    });
    expect(parseGitRemoteUrl('https://github.com/org/mobile-app.git')).toEqual({
      provider: 'github',
      repository: 'org/mobile-app',
    });
  });

  it('parses GitLab SaaS and self-hosted nested group remotes', () => {
    expect(parseGitRemoteUrl('git@gitlab.com:company/mobile/ios-app.git')).toEqual({
      provider: 'gitlab',
      repository: 'company/mobile/ios-app',
    });
    expect(parseGitRemoteUrl('https://gitlab.internal.io/team/app.git')).toEqual({
      provider: 'gitlab',
      repository: 'team/app',
      host: 'https://gitlab.internal.io',
    });
  });
});
