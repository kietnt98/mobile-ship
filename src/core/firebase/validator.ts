import crypto from 'node:crypto';

export interface ParsedServiceAccount {
  type: 'service_account';
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri: string;
}

export interface ServiceAccountValidationResult {
  valid: boolean;
  data?: ParsedServiceAccount;
  error?: string;
}

export function validateServiceAccountJson(raw: string): ServiceAccountValidationResult {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {
      valid: false,
      error: 'Invalid JSON format. Please provide a valid Firebase Service Account JSON file.',
    };
  }

  // Catch the #1 most common mistake: passing google-services.json instead of Service Account JSON
  if ('project_info' in parsed && 'client' in parsed) {
    return {
      valid: false,
      error:
        'This looks like a "google-services.json" app config file, NOT a Firebase Service Account JSON! Download the Service Account key from Firebase Console -> Project Settings -> Service accounts -> Generate new private key.',
    };
  }

  if (parsed.type !== 'service_account') {
    return {
      valid: false,
      error: `Expected "type": "service_account" in JSON, got "${String(parsed.type ?? 'missing')}".`,
    };
  }

  const missing = ['project_id', 'client_email', 'private_key'].filter(
    (k) => typeof parsed[k] !== 'string' || !(parsed[k] as string).trim(),
  );
  if (missing.length > 0) {
    return {
      valid: false,
      error: `Service Account JSON is missing required field(s): ${missing.join(', ')}.`,
    };
  }

  return {
    valid: true,
    data: {
      type: 'service_account',
      project_id: String(parsed.project_id),
      client_email: String(parsed.client_email),
      private_key: String(parsed.private_key),
      token_uri:
        typeof parsed.token_uri === 'string' && parsed.token_uri
          ? parsed.token_uri
          : 'https://oauth2.googleapis.com/token',
    },
  };
}

export function extractProjectNumberFromAppId(appId: string): string | null {
  // Firebase App ID format: 1:<projectNumber>:android:<hash> or 1:<projectNumber>:ios:<hash>
  const match = appId.trim().match(/^1:(\d+):(android|ios):/);
  return match?.[1] ?? null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export function createGoogleServiceAccountJwt(
  sa: ParsedServiceAccount,
  scope = 'https://www.googleapis.com/auth/cloud-platform',
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope,
      aud: sa.token_uri,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );

  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(sa.private_key));
  return `${signingInput}.${signature}`;
}

export interface FirebasePreFlightResult {
  ok: boolean;
  projectId: string;
  clientEmail: string;
  existingGroups: string[];
  missingGroups: string[];
  error?: string;
}

export async function checkFirebasePreFlight(options: {
  serviceAccountRaw: string;
  projectNumber: string;
  expectedGroups: string[];
  fetchImpl?: typeof fetch;
}): Promise<FirebasePreFlightResult> {
  const validation = validateServiceAccountJson(options.serviceAccountRaw);
  if (!validation.valid || !validation.data) {
    return {
      ok: false,
      projectId: '',
      clientEmail: '',
      existingGroups: [],
      missingGroups: options.expectedGroups,
      error: validation.error,
    };
  }

  const sa = validation.data;
  const fetchFn = options.fetchImpl ?? fetch;

  try {
    const assertion = createGoogleServiceAccountJwt(sa);
    const tokenRes = await fetchFn(sa.token_uri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });

    if (!tokenRes.ok) {
      const body = await tokenRes.text().catch(() => '');
      return {
        ok: false,
        projectId: sa.project_id,
        clientEmail: sa.client_email,
        existingGroups: [],
        missingGroups: options.expectedGroups,
        error: `Failed to authenticate Service Account (${tokenRes.status}): ${body}`,
      };
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return {
        ok: false,
        projectId: sa.project_id,
        clientEmail: sa.client_email,
        existingGroups: [],
        missingGroups: options.expectedGroups,
        error: 'Google OAuth2 response did not contain access_token.',
      };
    }

    const groupsRes = await fetchFn(
      `https://firebaseappdistribution.googleapis.com/v1/projects/${encodeURIComponent(options.projectNumber)}/groups`,
      {
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
        },
      },
    );

    if (groupsRes.status === 403) {
      return {
        ok: false,
        projectId: sa.project_id,
        clientEmail: sa.client_email,
        existingGroups: [],
        missingGroups: options.expectedGroups,
        error: `Service Account "${sa.client_email}" lacks Firebase App Distribution permissions on project "${sa.project_id}". Grant role "Firebase App Distribution Admin" in Google Cloud IAM.`,
      };
    }

    if (!groupsRes.ok) {
      const body = await groupsRes.text().catch(() => '');
      return {
        ok: false,
        projectId: sa.project_id,
        clientEmail: sa.client_email,
        existingGroups: [],
        missingGroups: options.expectedGroups,
        error: `Firebase App Distribution API error (${groupsRes.status}): ${body}`,
      };
    }

    const groupsJson = (await groupsRes.json()) as {
      groups?: Array<{ name?: string; displayName?: string }>;
    };

    // Group resource name format: projects/{projectNumber}/groups/{groupAlias}
    const existingGroups = (groupsJson.groups ?? [])
      .map((g) => g.name?.split('/').pop() ?? '')
      .filter(Boolean);

    const existingSet = new Set(existingGroups);
    const missingGroups = options.expectedGroups.filter((g) => !existingSet.has(g));

    return {
      ok: missingGroups.length === 0,
      projectId: sa.project_id,
      clientEmail: sa.client_email,
      existingGroups,
      missingGroups,
      error:
        missingGroups.length > 0
          ? `Firebase tester group(s) not found: ${missingGroups.join(', ')}. Existing groups: ${existingGroups.join(', ') || '(none)'}`
          : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      projectId: sa.project_id,
      clientEmail: sa.client_email,
      existingGroups: [],
      missingGroups: options.expectedGroups,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
