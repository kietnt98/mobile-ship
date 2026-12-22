import type { MobshipConfig } from '../config/schema.js';
import type { BuildArtifact, BuildRecord, BuildRegistry } from './types.js';

export const BUILD_TAG_PREFIX = 'mobship-build/';

function inferArtifactPlatform(name: string): 'android' | 'ios' | 'unknown' {
  const lower = name.toLowerCase();
  if (lower.endsWith('.aab') || lower.endsWith('.apk')) return 'android';
  if (lower.endsWith('.ipa')) return 'ios';
  return 'unknown';
}

export function parseBuildTag(tag: string): {
  env: string;
  versionName: string;
  buildNumber: string;
} {
  // Format: mobship-build/<env>/<versionName>+<buildNumber>
  const stripped = tag.startsWith(BUILD_TAG_PREFIX) ? tag.slice(BUILD_TAG_PREFIX.length) : tag;
  const slashIdx = stripped.indexOf('/');
  const env = slashIdx >= 0 ? stripped.slice(0, slashIdx) : 'unknown';
  const verPart = slashIdx >= 0 ? stripped.slice(slashIdx + 1) : stripped;
  const [versionName, buildNumber] = verPart.split('+');
  return {
    env: env || 'unknown',
    versionName: versionName || '0.0.0',
    buildNumber: buildNumber || '0',
  };
}

export class GitHubBuildRegistry implements BuildRegistry {
  private readonly apiBase: string;
  private readonly fetchFn: typeof fetch;

  constructor(
    private readonly config: {
      repository: string;
      token: string;
      host?: string;
      fetchImpl?: typeof fetch;
    },
  ) {
    this.apiBase = config.host
      ? `${config.host.replace(/\/$/, '')}/api/v3`
      : 'https://api.github.com';
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.config.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'mobship-cli',
    };
  }

  async listBuilds(limit = 20): Promise<BuildRecord[]> {
    const res = await this.fetchFn(
      `${this.apiBase}/repos/${this.config.repository}/releases?per_page=${Math.min(limit * 2, 100)}`,
      { headers: this.headers() },
    );
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GitHub Releases API error (${res.status}): ${body}`);
    }

    const releases = (await res.json()) as Array<{
      id: number;
      tag_name: string;
      name?: string;
      body?: string;
      html_url: string;
      created_at: string;
      target_commitish?: string;
      assets?: Array<{
        name: string;
        browser_download_url: string;
        size: number;
      }>;
    }>;

    return releases
      .filter((r) => r.tag_name.startsWith(BUILD_TAG_PREFIX))
      .slice(0, limit)
      .map((r) => {
        const parsed = parseBuildTag(r.tag_name);
        const artifacts: BuildArtifact[] = (r.assets ?? [])
          .filter((a) => !a.name.endsWith('.json'))
          .map((a) => ({
            name: a.name,
            platform: inferArtifactPlatform(a.name),
            downloadUrl: a.browser_download_url,
            sizeBytes: a.size,
          }));

        return {
          buildId: r.tag_name.slice(BUILD_TAG_PREFIX.length),
          tag: r.tag_name,
          env: parsed.env,
          versionName: parsed.versionName,
          buildNumber: parsed.buildNumber,
          branch: r.target_commitish,
          createdAt: r.created_at,
          url: r.html_url,
          artifacts,
          releaseNotes: r.body || undefined,
        };
      });
  }

  async getBuild(buildId: string): Promise<BuildRecord | null> {
    const tag = buildId.startsWith(BUILD_TAG_PREFIX) ? buildId : `${BUILD_TAG_PREFIX}${buildId}`;
    const res = await this.fetchFn(
      `${this.apiBase}/repos/${this.config.repository}/releases/tags/${encodeURIComponent(tag)}`,
      { headers: this.headers() },
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GitHub Releases API error (${res.status}): ${body}`);
    }

    const r = (await res.json()) as {
      tag_name: string;
      body?: string;
      html_url: string;
      created_at: string;
      target_commitish?: string;
      assets?: Array<{ name: string; browser_download_url: string; size: number }>;
    };

    const parsed = parseBuildTag(r.tag_name);
    return {
      buildId: r.tag_name.slice(BUILD_TAG_PREFIX.length),
      tag: r.tag_name,
      env: parsed.env,
      versionName: parsed.versionName,
      buildNumber: parsed.buildNumber,
      branch: r.target_commitish,
      createdAt: r.created_at,
      url: r.html_url,
      artifacts: (r.assets ?? [])
        .filter((a) => !a.name.endsWith('.json'))
        .map((a) => ({
          name: a.name,
          platform: inferArtifactPlatform(a.name),
          downloadUrl: a.browser_download_url,
          sizeBytes: a.size,
        })),
      releaseNotes: r.body || undefined,
    };
  }
}

export class GitLabBuildRegistry implements BuildRegistry {
  private readonly apiBase: string;
  private readonly projectId: string;
  private readonly host: string;
  private readonly fetchFn: typeof fetch;

  constructor(
    private readonly config: {
      repository: string;
      token: string;
      host?: string;
      fetchImpl?: typeof fetch;
    },
  ) {
    this.host = (config.host ?? 'https://gitlab.com').replace(/\/$/, '');
    this.apiBase = `${this.host}/api/v4`;
    this.projectId = encodeURIComponent(config.repository);
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  private headers(): Record<string, string> {
    return {
      'PRIVATE-TOKEN': this.config.token,
      'User-Agent': 'mobship-cli',
    };
  }

  async listBuilds(limit = 20): Promise<BuildRecord[]> {
    const res = await this.fetchFn(
      `${this.apiBase}/projects/${this.projectId}/packages?package_type=generic&package_name=mobship-builds&order_by=created_at&sort=desc&per_page=${limit}`,
      { headers: this.headers() },
    );
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GitLab Packages API error (${res.status}): ${body}`);
    }

    const packages = (await res.json()) as Array<{
      id: number;
      version: string;
      created_at: string;
      _links?: { web_path?: string };
    }>;

    const records: BuildRecord[] = [];
    for (const pkg of packages) {
      // version format: <env>-<versionName>+<buildNumber> or <env>__<versionName>__<buildNumber>
      const parts = pkg.version.split('__');
      const env = parts[0] ?? 'unknown';
      const versionName = parts[1] ?? pkg.version;
      const buildNumber = parts[2] ?? '0';

      let artifacts: BuildArtifact[] = [];
      try {
        const filesRes = await this.fetchFn(
          `${this.apiBase}/projects/${this.projectId}/packages/${pkg.id}/package_files`,
          { headers: this.headers() },
        );
        if (filesRes.ok) {
          const files = (await filesRes.json()) as Array<{ file_name: string; size: number }>;
          artifacts = files
            .filter((f) => !f.file_name.endsWith('.json'))
            .map((f) => ({
              name: f.file_name,
              platform: inferArtifactPlatform(f.file_name),
              downloadUrl: `${this.apiBase}/projects/${this.projectId}/packages/generic/mobship-builds/${encodeURIComponent(pkg.version)}/${encodeURIComponent(f.file_name)}`,
              sizeBytes: f.size,
            }));
        }
      } catch {
        // continue without file details
      }

      records.push({
        buildId: pkg.version,
        tag: pkg.version,
        env,
        versionName,
        buildNumber,
        createdAt: pkg.created_at,
        url: pkg._links?.web_path ? `${this.host}${pkg._links.web_path}` : `${this.host}/${this.config.repository}/-/packages`,
        artifacts,
      });
    }

    return records;
  }

  async getBuild(buildId: string): Promise<BuildRecord | null> {
    const builds = await this.listBuilds(50);
    return builds.find((b) => b.buildId === buildId || b.tag === buildId) ?? null;
  }
}

export function createBuildRegistry(config: MobshipConfig, token: string): BuildRegistry {
  if (config.ci.provider === 'github') {
    return new GitHubBuildRegistry({
      repository: config.ci.repository,
      token,
      host: config.ci.host,
    });
  }
  return new GitLabBuildRegistry({
    repository: config.ci.repository,
    token,
    host: config.ci.host,
  });
}
