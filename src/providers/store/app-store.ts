import crypto from 'node:crypto';
import type {
  NormalizedReviewState,
  StoreReviewSnapshot,
  StoreReviewTracker,
} from './types.js';

export interface AppStoreConnectConfig {
  keyId: string;
  issuerId: string;
  privateKeyPem: string;
  appId: string;
  fetchImpl?: typeof fetch;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export function createAppStoreConnectJwt(
  keyId: string,
  issuerId: string,
  privateKeyPem: string,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const header = base64UrlEncode(
    JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }),
  );
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: issuerId,
      iat: nowSec,
      exp: nowSec + 1200, // Apple max 20 minutes
      aud: 'appstoreconnect-v1',
    }),
  );

  const signingInput = `${header}.${payload}`;
  const signature = crypto.sign('sha256', Buffer.from(signingInput), {
    key: privateKeyPem,
    dsaEncoding: 'ieee-p1363', // Required by JWT ES256 (raw r||s 64 bytes)
  });

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function mapAppleReviewState(rawState: string): NormalizedReviewState {
  switch (rawState.toUpperCase()) {
    case 'PREPARE_FOR_SUBMISSION':
      return 'draft';
    case 'WAITING_FOR_REVIEW':
    case 'WAITING_FOR_EXPORT_COMPLIANCE':
      return 'waiting_for_review';
    case 'IN_REVIEW':
    case 'PENDING_APPLE_RELEASE':
      return 'in_review';
    case 'PENDING_DEVELOPER_RELEASE':
    case 'ACCEPTED':
      return 'approved';
    case 'READY_FOR_SALE':
    case 'READY_FOR_DISTRIBUTION':
      return 'live';
    case 'REJECTED':
    case 'METADATA_REJECTED':
    case 'DEVELOPER_REJECTED':
    case 'INVALID_BINARY':
      return 'rejected';
    case 'REMOVED_FROM_SALE':
    case 'DEVELOPER_REMOVED_FROM_SALE':
      return 'halted';
    default:
      return 'unknown';
  }
}

export class AppStoreConnectClient implements StoreReviewTracker {
  readonly store = 'app-store' as const;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly config: AppStoreConnectConfig) {
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  async fetchLatestStatuses(): Promise<StoreReviewSnapshot[]> {
    const jwt = createAppStoreConnectJwt(
      this.config.keyId,
      this.config.issuerId,
      this.config.privateKeyPem,
    );

    const url = `https://api.appstoreconnect.apple.com/v1/apps/${encodeURIComponent(this.config.appId)}/appStoreVersions?limit=5`;
    const res = await this.fetchFn(url, {
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`App Store Connect API error (${res.status}): ${body}`);
    }

    const data = (await res.json()) as {
      data?: Array<{
        id: string;
        attributes?: {
          versionString?: string;
          appStoreState?: string;
          appVersionState?: string;
          platform?: string;
        };
      }>;
    };

    const checkedAt = new Date().toISOString();
    const consoleUrl = `https://appstoreconnect.apple.com/apps/${this.config.appId}/appstore`;

    return (data.data ?? []).map((item) => {
      const versionName = item.attributes?.versionString ?? item.id;
      const rawStatus =
        item.attributes?.appVersionState ?? item.attributes?.appStoreState ?? 'UNKNOWN';
      return {
        key: `app-store:${versionName}`,
        store: 'app-store',
        appIdentifier: this.config.appId,
        versionName,
        rawStatus,
        normalizedState: mapAppleReviewState(rawStatus),
        consoleUrl,
        checkedAt,
      };
    });
  }
}
