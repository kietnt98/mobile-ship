import {
  createGoogleServiceAccountJwt,
  validateServiceAccountJson,
} from '../../core/firebase/validator.js';
import type {
  NormalizedReviewState,
  StoreReviewSnapshot,
  StoreReviewTracker,
} from './types.js';

export interface GooglePlayClientConfig {
  packageName: string;
  serviceAccountJson: string;
  fetchImpl?: typeof fetch;
}

export function mapGooglePlayStatus(rawStatus: string): NormalizedReviewState {
  switch (rawStatus.toLowerCase()) {
    case 'draft':
      return 'draft';
    case 'inprogress':
      return 'in_review';
    case 'completed':
      return 'live';
    case 'halted':
      return 'halted';
    default:
      return 'unknown';
  }
}

export class GooglePlayClient implements StoreReviewTracker {
  readonly store = 'google-play' as const;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly config: GooglePlayClientConfig) {
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  private async getAccessToken(): Promise<string> {
    const validation = validateServiceAccountJson(this.config.serviceAccountJson);
    if (!validation.valid || !validation.data) {
      throw new Error(`Invalid GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: ${validation.error}`);
    }

    const sa = validation.data;
    const assertion = createGoogleServiceAccountJwt(
      sa,
      'https://www.googleapis.com/auth/androidpublisher',
    );

    const tokenRes = await this.fetchFn(sa.token_uri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });

    if (!tokenRes.ok) {
      const body = await tokenRes.text().catch(() => '');
      throw new Error(`Google Play OAuth2 error (${tokenRes.status}): ${body}`);
    }

    const json = (await tokenRes.json()) as { access_token?: string };
    if (!json.access_token) {
      throw new Error('Google Play OAuth2 response missing access_token');
    }
    return json.access_token;
  }

  async fetchLatestStatuses(): Promise<StoreReviewSnapshot[]> {
    const accessToken = await this.getAccessToken();
    const pkg = encodeURIComponent(this.config.packageName);
    const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}`;
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    };

    // 1. Create temporary read-only edit
    const editRes = await this.fetchFn(`${base}/edits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    if (!editRes.ok) {
      const body = await editRes.text().catch(() => '');
      throw new Error(`Google Play create edit error (${editRes.status}): ${body}`);
    }
    const { id: editId } = (await editRes.json()) as { id: string };

    try {
      // 2. Fetch all tracks
      const tracksRes = await this.fetchFn(`${base}/edits/${encodeURIComponent(editId)}/tracks`, {
        headers,
      });
      if (!tracksRes.ok) {
        const body = await tracksRes.text().catch(() => '');
        throw new Error(`Google Play get tracks error (${tracksRes.status}): ${body}`);
      }

      const data = (await tracksRes.json()) as {
        tracks?: Array<{
          track: string;
          releases?: Array<{
            name?: string;
            versionCodes?: string[];
            status?: string;
            userFraction?: number;
          }>;
        }>;
      };

      const checkedAt = new Date().toISOString();
      const consoleUrl = `https://play.google.com/console/u/0/developers`;
      const snapshots: StoreReviewSnapshot[] = [];

      for (const track of data.tracks ?? []) {
        const latest = track.releases?.[0];
        if (!latest) continue;
        const versionCodes = latest.versionCodes?.join(',') ?? '';
        const versionName = latest.name ?? (versionCodes || 'unknown');
        const rawStatus = latest.status ?? 'statusUnspecified';

        snapshots.push({
          key: `google-play:${track.track}:${versionCodes || versionName}`,
          store: 'google-play',
          appIdentifier: this.config.packageName,
          versionName,
          buildNumber: versionCodes || undefined,
          track: track.track,
          rawStatus,
          normalizedState: mapGooglePlayStatus(rawStatus),
          consoleUrl,
          checkedAt,
        });
      }

      return snapshots;
    } finally {
      // 3. Clean up temporary edit
      await this.fetchFn(`${base}/edits/${encodeURIComponent(editId)}`, {
        method: 'DELETE',
        headers,
      }).catch(() => {});
    }
  }
}
