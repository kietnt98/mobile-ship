export interface BuildArtifact {
  name: string;
  platform: 'android' | 'ios' | 'unknown';
  downloadUrl: string;
  sizeBytes?: number;
}

export interface BuildRecord {
  buildId: string;
  tag: string;
  env: string;
  versionName: string;
  buildNumber: string;
  branch?: string;
  commitSha?: string;
  createdAt: string;
  url: string;
  artifacts: BuildArtifact[];
  releaseNotes?: string;
}

export interface BuildRegistry {
  listBuilds(limit?: number): Promise<BuildRecord[]>;
  getBuild(buildId: string): Promise<BuildRecord | null>;
}
