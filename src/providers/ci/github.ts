import sealedbox from 'tweetnacl-sealedbox-js';
import type {
  CIProvider,
  PipelineRun,
  SetSecretOptions,
  TriggerBuildParams,
  TriggerBuildResult,
  TriggerReleaseParams,
} from './types.js';

export interface GitHubProviderConfig {
  repository: string;
  token: string;
  host?: string;
  workflowFile?: string;
  fetchImpl?: typeof fetch;
}

export class GitHubProvider implements CIProvider {
  readonly type = 'github' as const;
  private readonly apiBase: string;
  private readonly webBase: string;
  private readonly workflowFile: string;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly config: GitHubProviderConfig) {
    this.apiBase = config.host
      ? `${config.host.replace(/\/$/, '')}/api/v3`
      : 'https://api.github.com';
    this.webBase = config.host
      ? config.host.replace(/\/$/, '')
      : 'https://github.com';
    this.workflowFile = config.workflowFile ?? 'mobship-build.yml';
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.config.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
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
      throw new Error(`GitHub API error (${res.status} ${res.statusText}) at ${endpoint}: ${body}`);
    }
    return res;
  }

  async triggerBuild(params: TriggerBuildParams): Promise<TriggerBuildResult> {
    const inputs: Record<string, string> = {
      env: params.env,
      platform: params.platform,
    };
    if (params.version) inputs.version = params.version;
    if (params.buildNumber) inputs.build_number = params.buildNumber;
    if (params.bump) inputs.bump = params.bump;
    if (params.notes) inputs.notes = params.notes;

    await this.request(
      `/repos/${this.config.repository}/actions/workflows/${this.workflowFile}/dispatches`,
      {
        method: 'POST',
        body: JSON.stringify({
          ref: params.branch,
          inputs,
        }),
      },
    );

    const pipelineUrl = `${this.webBase}/${this.config.repository}/actions/workflows/${this.workflowFile}`;
    return {
      provider: 'github',
      triggered: true,
      pipelineUrl,
      message: `Triggered GitHub Actions workflow "${this.workflowFile}" on branch "${params.branch}"`,
    };
  }

  async triggerRelease(params: TriggerReleaseParams): Promise<TriggerBuildResult> {
    const releaseWorkflow = 'mobship-release.yml';
    const inputs: Record<string, string> = {
      build_id: params.buildId,
      store: params.store,
      play_track: params.playTrack ?? 'internal',
      play_rollout: params.playRollout ?? '1.0',
      ios_destination: params.iosDestination ?? 'testflight',
    };
    if (params.notes) inputs.notes = params.notes;

    await this.request(
      `/repos/${this.config.repository}/actions/workflows/${releaseWorkflow}/dispatches`,
      {
        method: 'POST',
        body: JSON.stringify({
          ref: params.branch,
          inputs,
        }),
      },
    );

    const pipelineUrl = `${this.webBase}/${this.config.repository}/actions/workflows/${releaseWorkflow}`;
    return {
      provider: 'github',
      triggered: true,
      pipelineUrl,
      message: `Triggered GitHub Actions release workflow "${releaseWorkflow}" for build "${params.buildId}"`,
    };
  }

  async setSecret(name: string, value: string, _options?: SetSecretOptions): Promise<void> {
    const keyRes = await this.request(
      `/repos/${this.config.repository}/actions/secrets/public-key`,
    );
    const { key, key_id } = (await keyRes.json()) as { key: string; key_id: string };

    const messageBytes = Buffer.from(value, 'utf-8');
    const keyBytes = Buffer.from(key, 'base64');
    const encryptedBytes = sealedbox.seal(new Uint8Array(messageBytes), new Uint8Array(keyBytes));
    const encryptedValue = Buffer.from(encryptedBytes).toString('base64');

    await this.request(
      `/repos/${this.config.repository}/actions/secrets/${encodeURIComponent(name)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          encrypted_value: encryptedValue,
          key_id,
        }),
      },
    );
  }

  async listSecrets(): Promise<string[]> {
    const res = await this.request(
      `/repos/${this.config.repository}/actions/secrets?per_page=100`,
    );
    const data = (await res.json()) as { secrets?: Array<{ name: string }> };
    return (data.secrets ?? []).map((s) => s.name);
  }

  async getRecentRuns(limit = 5): Promise<PipelineRun[]> {
    const res = await this.request(
      `/repos/${this.config.repository}/actions/workflows/${this.workflowFile}/runs?per_page=${limit}`,
    );
    const data = (await res.json()) as {
      workflow_runs?: Array<{
        id: number;
        status: string;
        conclusion: string | null;
        head_branch: string;
        html_url: string;
        created_at: string;
      }>;
    };
    return (data.workflow_runs ?? []).map((run) => ({
      id: String(run.id),
      status: run.status,
      conclusion: run.conclusion,
      branch: run.head_branch,
      url: run.html_url,
      createdAt: run.created_at,
    }));
  }
}
