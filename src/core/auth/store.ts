import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { CIProviderType } from '../config/schema.js';

export interface CredentialsFile {
  github?: {
    token: string;
    host?: string;
    hosts?: Record<string, string>;
  };
  gitlab?: {
    token: string;
    host?: string;
    hosts?: Record<string, string>;
  };
}

export function normalizeHost(host?: string): string | undefined {
  if (!host?.trim()) return undefined;
  return host.trim().replace(/\/+$/, '').toLowerCase();
}

export function getCredentialsPath(): string {
  return path.join(os.homedir(), '.mobship', 'credentials.json');
}

export function readCredentials(): CredentialsFile {
  const credPath = getCredentialsPath();
  if (!fs.existsSync(credPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(credPath, 'utf-8')) as CredentialsFile;
  } catch {
    return {};
  }
}

export function saveCredentials(creds: CredentialsFile): string {
  const credPath = getCredentialsPath();
  fs.mkdirSync(path.dirname(credPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(credPath, JSON.stringify(creds, null, 2), { encoding: 'utf-8', mode: 0o600 });
  return credPath;
}

export function saveProviderToken(
  provider: CIProviderType,
  token: string,
  host?: string,
): string {
  const creds = readCredentials();
  const normalized = normalizeHost(host);
  const existing = creds[provider] ?? { token: '' };

  if (normalized) {
    existing.hosts = { ...(existing.hosts ?? {}), [normalized]: token };
    if (!existing.token) {
      existing.token = token;
      existing.host = normalized;
    }
  } else {
    existing.token = token;
  }

  creds[provider] = existing;
  return saveCredentials(creds);
}

export function resolveProviderToken(
  provider: CIProviderType,
  host?: string,
): {
  token: string | null;
  source: 'env' | 'credentials_file' | 'cli' | 'none';
} {
  const normalizedHost = normalizeHost(host);
  const creds = readCredentials();

  if (provider === 'github') {
    const envToken = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
    if (envToken) return { token: envToken, source: 'env' };

    if (normalizedHost && creds.github?.hosts?.[normalizedHost]) {
      return { token: creds.github.hosts[normalizedHost], source: 'credentials_file' };
    }
    if (creds.github?.token) {
      return { token: creds.github.token, source: 'credentials_file' };
    }

    try {
      const ghToken = execFileSync('gh', ['auth', 'token'], {
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (ghToken) return { token: ghToken, source: 'cli' };
    } catch {
      // gh CLI not installed or not logged in
    }

    return { token: null, source: 'none' };
  }

  if (provider === 'gitlab') {
    const envToken = process.env.GITLAB_TOKEN ?? process.env.GL_TOKEN;
    if (envToken) return { token: envToken, source: 'env' };

    if (normalizedHost && creds.gitlab?.hosts?.[normalizedHost]) {
      return { token: creds.gitlab.hosts[normalizedHost], source: 'credentials_file' };
    }
    if (creds.gitlab?.token) {
      return { token: creds.gitlab.token, source: 'credentials_file' };
    }

    return { token: null, source: 'none' };
  }

  return { token: null, source: 'none' };
}
