export type NotificationStatus = 'success' | 'failure' | 'started';

export interface BuildNotificationPayload {
  projectName: string;
  env: string;
  platform: string;
  versionName: string;
  buildNumber: string;
  status: NotificationStatus;
  branch?: string;
  commitSha?: string;
  releaseNotes?: string;
  firebaseUrl?: string;
  pipelineUrl?: string;
  errorMessage?: string;
}

export interface NotifierResult {
  channel: 'telegram' | 'discord';
  sent: boolean;
  error?: string;
}

export interface Notifier {
  readonly channel: 'telegram' | 'discord';
  send(payload: BuildNotificationPayload): Promise<NotifierResult>;
}
