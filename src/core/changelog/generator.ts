import { execFileSync } from 'node:child_process';

export interface CommitEntry {
  hash: string;
  subject: string;
  author: string;
  type: 'feat' | 'fix' | 'perf' | 'refactor' | 'chore' | 'other';
  scope?: string;
  description: string;
}

export interface GenerateChangelogOptions {
  cwd?: string;
  sinceRef?: string;
  maxCommits?: number;
}

const CONVENTIONAL_RE = /^([a-zA-Z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/;

export function parseCommitSubject(subject: string): Pick<CommitEntry, 'type' | 'scope' | 'description'> {
  const match = subject.match(CONVENTIONAL_RE);
  if (!match) {
    return { type: 'other', description: subject.trim() };
  }

  const rawType = match[1].toLowerCase();
  const scope = match[2]?.trim();
  const description = match[3].trim();

  const knownTypes = ['feat', 'fix', 'perf', 'refactor', 'chore'] as const;
  const type = (knownTypes as readonly string[]).includes(rawType)
    ? (rawType as CommitEntry['type'])
    : 'other';

  return { type, scope, description };
}

export function getRecentCommits(options: GenerateChangelogOptions = {}): CommitEntry[] {
  const cwd = options.cwd ?? process.cwd();
  const maxCommits = options.maxCommits ?? 25;

  let rangeArgs: string[] = [];
  if (options.sinceRef) {
    rangeArgs = [`${options.sinceRef}..HEAD`];
  } else {
    // Try to find latest tag
    try {
      const latestTag = execFileSync('git', ['describe', '--tags', '--abbrev=0'], {
        cwd,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (latestTag) {
        rangeArgs = [`${latestTag}..HEAD`];
      }
    } catch {
      // No tags yet, use recent commits
    }
  }

  const format = '%h%x1f%s%x1f%an';
  try {
    const raw = execFileSync(
      'git',
      ['log', ...rangeArgs, `-n`, String(maxCommits), '--no-merges', `--pretty=format:${format}`],
      {
        cwd,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    ).trim();

    if (!raw) return [];

    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash, subject, author] = line.split('\x1f');
        const parsed = parseCommitSubject(subject ?? '');
        return {
          hash: hash ?? '',
          subject: subject ?? '',
          author: author ?? '',
          ...parsed,
        };
      });
  } catch {
    return [];
  }
}

export function formatChangelog(commits: CommitEntry[]): string {
  if (commits.length === 0) {
    return 'No commit changes detected since last build.';
  }

  const groups: Record<string, { label: string; items: CommitEntry[] }> = {
    feat: { label: '✨ Features', items: [] },
    fix: { label: '🐛 Bug Fixes', items: [] },
    perf: { label: '⚡ Performance', items: [] },
    refactor: { label: '♻️ Refactors', items: [] },
    other: { label: '📝 Other Changes', items: [] },
    chore: { label: '🔧 Chores', items: [] },
  };

  for (const commit of commits) {
    groups[commit.type].items.push(commit);
  }

  const sections: string[] = [];
  for (const key of ['feat', 'fix', 'perf', 'refactor', 'other', 'chore']) {
    const group = groups[key];
    if (group.items.length === 0) continue;
    const lines = group.items.map((c) => {
      const scopePrefix = c.scope ? `**${c.scope}**: ` : '';
      return `- ${scopePrefix}${c.description} (${c.hash})`;
    });
    sections.push(`${group.label}\n${lines.join('\n')}`);
  }

  return sections.join('\n\n');
}

export function generateChangelog(options: GenerateChangelogOptions = {}): string {
  const commits = getRecentCommits(options);
  return formatChangelog(commits);
}
