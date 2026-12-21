import { execFileSync } from 'node:child_process';
import type { CIProviderType } from '../config/schema.js';

export interface DetectedGitInfo {
  isGitRepo: boolean;
  provider: CIProviderType | null;
  repository: string | null;
  host?: string;
  remoteUrl?: string;
  currentBranch: string;
  commitSha?: string;
}

export function parseGitRemoteUrl(remoteUrl: string): {
  provider: CIProviderType | null;
  repository: string | null;
  host?: string;
} {
  const trimmed = remoteUrl.trim().replace(/\.git$/, '');

  // SSH format: git@github.com:owner/repo or git@gitlab.company.com:group/sub/repo
  const sshMatch = trimmed.match(/^git@([^:]+):(.+)$/);
  if (sshMatch) {
    const hostname = sshMatch[1].toLowerCase();
    const repoPath = sshMatch[2].replace(/^\/+/, '');
    return classifyHost(hostname, repoPath);
  }

  // HTTPS/HTTP/SSH URL format: https://github.com/owner/repo
  try {
    const parsed = new URL(trimmed);
    const hostname = parsed.hostname.toLowerCase();
    const repoPath = parsed.pathname.replace(/^\/+/, '');
    return classifyHost(hostname, repoPath);
  } catch {
    return { provider: null, repository: null };
  }
}

function classifyHost(
  hostname: string,
  repoPath: string,
): { provider: CIProviderType | null; repository: string | null; host?: string } {
  if (!repoPath) return { provider: null, repository: null };

  if (hostname === 'github.com') {
    return { provider: 'github', repository: repoPath };
  }
  if (hostname === 'gitlab.com') {
    return { provider: 'gitlab', repository: repoPath };
  }
  if (hostname.includes('github')) {
    return { provider: 'github', repository: repoPath, host: `https://${hostname}` };
  }
  if (hostname.includes('gitlab')) {
    return { provider: 'gitlab', repository: repoPath, host: `https://${hostname}` };
  }

  return { provider: null, repository: repoPath, host: `https://${hostname}` };
}

function runGit(args: string[], cwd: string): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

export function detectGitInfo(cwd = process.cwd()): DetectedGitInfo {
  const inside = runGit(['rev-parse', '--is-inside-work-tree'], cwd);
  if (inside !== 'true') {
    return {
      isGitRepo: false,
      provider: null,
      repository: null,
      currentBranch: 'main',
    };
  }

  const remoteUrl = runGit(['remote', 'get-url', 'origin'], cwd) ?? undefined;
  const currentBranch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd) ?? 'main';
  const commitSha = runGit(['rev-parse', '--short', 'HEAD'], cwd) ?? undefined;

  if (!remoteUrl) {
    return {
      isGitRepo: true,
      provider: null,
      repository: null,
      currentBranch,
      commitSha,
    };
  }

  const parsed = parseGitRemoteUrl(remoteUrl);
  return {
    isGitRepo: true,
    provider: parsed.provider,
    repository: parsed.repository,
    host: parsed.host,
    remoteUrl,
    currentBranch,
    commitSha,
  };
}
