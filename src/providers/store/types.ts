export type StoreKind = 'app-store' | 'google-play';

export type NormalizedReviewState =
  | 'draft'
  | 'waiting_for_review'
  | 'in_review'
  | 'approved'
  | 'live'
  | 'rejected'
  | 'halted'
  | 'unknown';

export interface StoreReviewSnapshot {
  key: string; // e.g. "app-store:1.2.0" or "google-play:production:120"
  store: StoreKind;
  appIdentifier: string;
  versionName: string;
  buildNumber?: string;
  track?: string;
  rawStatus: string;
  normalizedState: NormalizedReviewState;
  consoleUrl: string;
  checkedAt: string;
}

export interface StoreReviewTracker {
  readonly store: StoreKind;
  fetchLatestStatuses(): Promise<StoreReviewSnapshot[]>;
}
