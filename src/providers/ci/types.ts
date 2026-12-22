import type { CIProviderType } from '../../core/config/schema.js';

export interface TriggerBuildParams {
  branch: string;
  env: string;
  platform: 'android' | 'ios' | 'all';
  version?: string;
  buildNumber?: string;
  bump?: 'major' | 'minor' | 'patch';
  notes?: string;
}

export interface TriggerBuildResult {
  provider: CIProviderType;
  triggered: boolean;
  pipelineUrl: string;
  pipelineId?: string;
  message: string;
}

export interface TriggerReleaseParams {
  branch: string;
  buildId: string;
  store: 'google-play' | 'app-store' | 'both';
  playTrack?: string;
  playRollout?: string;
  iosDestination?: 'testflight' | 'appstore';
  notes?: string;
}

export interface SetSecretOptions {
  masked?: boolean;
  protected?: boolean;
}

export interface PipelineRun {
  id: string;
  status: string;
  conclusion?: string | null;
  branch: string;
  url: string;
  createdAt: string;
}

export interface CIProvider {
  readonly type: CIProviderType;
  triggerBuild(params: TriggerBuildParams): Promise<TriggerBuildResult>;
  triggerRelease(params: TriggerReleaseParams): Promise<TriggerBuildResult>;
  setSecret(name: string, value: string, options?: SetSecretOptions): Promise<void>;
  listSecrets(): Promise<string[]>;
  getRecentRuns(limit?: number): Promise<PipelineRun[]>;
}
