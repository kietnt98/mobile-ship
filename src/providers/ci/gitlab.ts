import type {
  CIProvider,
  PipelineRun,
  SetSecretOptions,
  TriggerBuildParams,
  TriggerBuildResult,
  TriggerReleaseParams,
} from './types.js';

export interface GitLabProviderConfig {
  repository: string;
  token: string;
  host?: string;
  fetchImpl?: typeof fetch;
}

export class GitLabProvider implements CIProvider {
  readonly type = 'gitlab' as const;
  private readonly apiBase: string;
  private readonly projectId: string;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly config: GitLabProviderConfig) {
    const baseHost = (config.host ?? 'https://gitlab.com').replace(/\/$/, '');
    this.apiBase = `${baseHost}/api/v4`;
    this.projectId = encodeURIComponent(config.repository);
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  private headers(): Record<string, string> {
    return {
      'PRIVATE-TOKEN': this.config.token,
      'Content-Type': 'application/json',
      'User-Agent': 'mobship-cli',
    };
  }

  private async request(endpoint: string, init?: RequestInit): Promise<Response> {
    const url = `${this.apiBase}${endpoint}`;
    const res = await this.fetchFn(url, {
      ...init,
      headers: {
        ...this.headers(),
        ...(init?.headers as Record<string, string> | undefined),
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GitLab API error (${res.status} ${res.statusText}) at ${endpoint}: ${body}`);
    }
    return res;
  }

  async triggerBuild(params: TriggerBuildParams): Promise<TriggerBuildResult> {
    const variables: Array<{ key: string; value: string }> = [
      { key: 'MOBSHIP_ACTION', value: 'build' },
      { key: 'MOBSHIP_ENV', value: params.env },
      { key: 'MOBSHIP_PLATFORM', value: params.platform },
    ];
    if (params.version) variables.push({ key: 'MOBSHIP_VERSION', value: params.version });
    if (params.buildNumber) variables.push({ key: 'MOBSHIP_BUILD_NUMBER', value: params.buildNumber });
    if (params.bump) variables.push({ key: 'MOBSHIP_BUMP', value: params.bump });
    if (params.notes) variables.push({ key: 'MOBSHIP_NOTES', value: params.notes });

    const res = await this.request(`/projects/${this.projectId}/pipeline`, {
      method: 'POST',
      body: JSON.stringify({
        ref: params.branch,
        variables,
      }),
    });

    const data = (await res.json()) as { id: number; web_url: string };
    return {
      provider: 'gitlab',
      triggered: true,
      pipelineId: String(data.id),
      pipelineUrl: data.web_url,
      message: `Triggered GitLab pipeline #${data.id} on branch "${params.branch}"`,
    };
  }

  async triggerRelease(params: TriggerReleaseParams): Promise<TriggerBuildResult> {
    const variables: Array<{ key: string; value: string }> = [
      { key: 'MOBSHIP_ACTION', value: 'release' },
      { key: 'MOBSHIP_BUILD_ID', value: params.buildId },
      { key: 'MOBSHIP_STORE', value: params.store },
      { key: 'MOBSHIP_PLAY_TRACK', value: params.playTrack ?? 'internal' },
      { key: 'MOBSHIP_PLAY_ROLLOUT', value: params.playRollout ?? '1.0' },
      { key: 'MOBSHIP_IOS_DESTINATION', value: params.iosDestination ?? 'testflight' },
    ];
    if (params.notes) variables.push({ key: 'MOBSHIP_NOTES', value: params.notes });

    const res = await this.request(`/projects/${this.projectId}/pipeline`, {
      method: 'POST',
      body: JSON.stringify({
        ref: params.branch,
        variables,
      }),
    });

    const data = (await res.json()) as { id: number; web_url: string };
    return {
      provider: 'gitlab',
      triggered: true,
      pipelineId: String(data.id),
      pipelineUrl: data.web_url,
      message: `Triggered GitLab release pipeline #${data.id} for build "${params.buildId}"`,
    };
  }

  async setSecret(name: string, value: string, options?: SetSecretOptions): Promise<void> {
    // GitLab masked variables must be >= 8 chars and no whitespace/newlines
    const canMask =
      (options?.masked ?? true) &&
      value.length >= 8 &&
      !/[\s]/.test(value);

    const payload = {
      key: name,
      value,
      masked: canMask,
      protected: options?.protected ?? false,
    };

    const updateUrl = `${this.apiBase}/projects/${this.projectId}/variables/${encodeURIComponent(name)}`;
    const putRes = await this.fetchFn(updateUrl, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify(payload),
    });

    if (putRes.ok) return;

    if (putRes.status === 404) {
      await this.request(`/projects/${this.projectId}/variables`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return;
    }

    const body = await putRes.text().catch(() => '');
    throw new Error(`GitLab API error (${putRes.status}) setting variable ${name}: ${body}`);
  }

  async listSecrets(): Promise<string[]> {
    const res = await this.request(`/projects/${this.projectId}/variables?per_page=100`);
    const data = (await res.json()) as Array<{ key: string }>;
    return data.map((v) => v.key);
  }

  async getRecentRuns(limit = 5): Promise<PipelineRun[]> {
    const res = await this.request(`/projects/${this.projectId}/pipelines?per_page=${limit}`);
    const data = (await res.json()) as Array<{
      id: number;
      status: string;
      ref: string;
      web_url: string;
      created_at: string;
    }>;
    return data.map((p) => ({
      id: String(p.id),
      status: p.status,
      branch: p.ref,
      url: p.web_url,
      createdAt: p.created_at,
    }));
  }
}
