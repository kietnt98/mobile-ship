import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { Platform, ProjectType } from '../config/schema.js';

export interface DetectedProject {
  name: string;
  type: ProjectType | null;
  platforms: Platform[];
  androidDir?: string;
  iosDir?: string;
}

function hasIosFiles(dir: string): boolean {
  if (!fs.existsSync(dir)) return false;
  const entries = fs.readdirSync(dir);
  return entries.some(
    (entry) =>
      entry.endsWith('.xcodeproj') ||
      entry.endsWith('.xcworkspace') ||
      entry === 'Podfile' ||
      entry === 'Package.swift',
  );
}

function hasAndroidFiles(dir: string): boolean {
  if (!fs.existsSync(dir)) return false;
  return (
    fs.existsSync(path.join(dir, 'build.gradle')) ||
    fs.existsSync(path.join(dir, 'build.gradle.kts')) ||
    fs.existsSync(path.join(dir, 'settings.gradle')) ||
    fs.existsSync(path.join(dir, 'settings.gradle.kts'))
  );
}

export function detectProject(cwd = process.cwd()): DetectedProject {
  const fallbackName = path.basename(cwd);

  // 1. Flutter project
  const pubspecPath = path.join(cwd, 'pubspec.yaml');
  if (fs.existsSync(pubspecPath)) {
    let name = fallbackName;
    try {
      const parsed = YAML.parse(fs.readFileSync(pubspecPath, 'utf-8')) as { name?: string };
      if (parsed?.name) name = parsed.name;
    } catch {
      // ignore parse error, keep fallback name
    }

    const platforms: Platform[] = [];
    const androidDir = path.join(cwd, 'android');
    const iosDir = path.join(cwd, 'ios');
    if (fs.existsSync(androidDir)) platforms.push('android');
    if (fs.existsSync(iosDir)) platforms.push('ios');
    if (platforms.length === 0) platforms.push('android', 'ios');

    return {
      name,
      type: 'flutter',
      platforms,
      androidDir: fs.existsSync(androidDir) ? 'android' : undefined,
      iosDir: fs.existsSync(iosDir) ? 'ios' : undefined,
    };
  }

  // 2. Android Native project
  if (hasAndroidFiles(cwd) || hasAndroidFiles(path.join(cwd, 'app'))) {
    return {
      name: fallbackName,
      type: 'android',
      platforms: ['android'],
      androidDir: '.',
    };
  }

  // 3. iOS Native project
  if (hasIosFiles(cwd)) {
    return {
      name: fallbackName,
      type: 'ios',
      platforms: ['ios'],
      iosDir: '.',
    };
  }

  return {
    name: fallbackName,
    type: null,
    platforms: ['android', 'ios'],
  };
}
