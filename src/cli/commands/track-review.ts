import path from 'node:path';
import pc from 'picocolors';
import { loadConfig } from '../../core/config/loader.js';
import {
  diffReviewSnapshots,
  loadReviewState,
  saveReviewState,
} from '../../core/store/review-state.js';
import { dispatchReviewChangeNotifications } from '../../providers/notify/review-notify.js';
import { AppStoreConnectClient } from '../../providers/store/app-store.js';
import { GooglePlayClient } from '../../providers/store/google-play.js';
import type { StoreReviewSnapshot } from '../../providers/store/types.js';

export interface TrackReviewOptions {
  stateFile?: string;
  notify?: boolean;
  cwd?: string;
}

function decodePrivateKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes('BEGIN PRIVATE KEY')) {
    return trimmed;
  }
  return Buffer.from(trimmed, 'base64').toString('utf-8');
}

export async function runTrackReviewCommand(options: TrackReviewOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd);
  const statePath = path.resolve(cwd, options.stateFile ?? '.mobship/review-state.json');

  const snapshots: StoreReviewSnapshot[] = [];

  // 1. Poll Apple App Store Connect (if configured)
  const iosAppId = config.stores?.ios?.app_id;
  const keyId = process.env.APP_STORE_CONNECT_API_KEY_ID;
  const issuerId = process.env.APP_STORE_CONNECT_ISSUER_ID;
  const keyP8 = process.env.APP_STORE_CONNECT_API_KEY_P8;

  if (iosAppId && keyId && issuerId && keyP8) {
    const asc = new AppStoreConnectClient({
      appId: iosAppId,
      keyId,
      issuerId,
      privateKeyPem: decodePrivateKey(keyP8),
    });
    const iosSnaps = await asc.fetchLatestStatuses();
    snapshots.push(...iosSnaps);
    console.log(pc.green(`✔ Checked Apple App Store (${iosSnaps.length} versions)`));
  } else {
    console.log(
      pc.dim(
        '○ Skipping Apple App Store (configure stores.ios.app_id & APP_STORE_CONNECT_API_KEY_* env vars)',
      ),
    );
  }

  // 2. Poll Google Play (if configured)
  const packageName = config.stores?.android?.package_name;
  const playSaJson = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;

  if (packageName && playSaJson) {
    const gplay = new GooglePlayClient({
      packageName,
      serviceAccountJson: playSaJson,
    });
    const playSnaps = await gplay.fetchLatestStatuses();
    snapshots.push(...playSnaps);
    console.log(pc.green(`✔ Checked Google Play (${playSnaps.length} track releases)`));
  } else {
    console.log(
      pc.dim(
        '○ Skipping Google Play (configure stores.android.package_name & GOOGLE_PLAY_SERVICE_ACCOUNT_JSON)',
      ),
    );
  }

  if (snapshots.length === 0) {
    console.log(pc.yellow('\nNo store statuses fetched.\n'));
    return;
  }

  const prevState = loadReviewState(statePath);
  const { changes, nextState } = diffReviewSnapshots(prevState, snapshots);
  saveReviewState(statePath, nextState);

  console.log(pc.bold(`\nStore Review Statuses (${snapshots.length}):`));
  for (const s of snapshots) {
    const trackStr = s.track ? ` [${s.track}]` : '';
    console.log(`  • ${pc.cyan(s.store)}${trackStr} ${s.versionName} -> ${pc.bold(s.rawStatus)} (${s.normalizedState})`);
  }

  if (changes.length === 0) {
    console.log(pc.dim('\nNo status changes since last check.\n'));
    return;
  }

  console.log(pc.yellow(`\n⚡ Detected ${changes.length} status change(s)!`));
  if (options.notify) {
    const results = await dispatchReviewChangeNotifications(config, changes);
    for (const r of results) {
      if (r.sent) console.log(pc.green(`  ✔ Sent review update to ${r.channel}`));
      else console.error(pc.red(`  ✖ Failed to notify ${r.channel}: ${r.error}`));
    }
  }
  console.log('');
}
