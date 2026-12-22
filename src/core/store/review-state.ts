import fs from 'node:fs';
import path from 'node:path';
import type { StoreReviewSnapshot } from '../../providers/store/types.js';

export interface ReviewStateFile {
  updatedAt: string;
  entries: Record<string, StoreReviewSnapshot>;
}

export interface ReviewStatusChange {
  snapshot: StoreReviewSnapshot;
  previousRawStatus: string | null;
  isNew: boolean;
}

export function loadReviewState(filePath: string): ReviewStateFile {
  if (!fs.existsSync(filePath)) {
    return { updatedAt: '', entries: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as ReviewStateFile;
    return {
      updatedAt: parsed.updatedAt ?? '',
      entries: parsed.entries ?? {},
    };
  } catch {
    return { updatedAt: '', entries: {} };
  }
}

export function saveReviewState(filePath: string, state: ReviewStateFile): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf-8');
}

export function diffReviewSnapshots(
  previous: ReviewStateFile,
  current: StoreReviewSnapshot[],
): { changes: ReviewStatusChange[]; nextState: ReviewStateFile } {
  const nextEntries: Record<string, StoreReviewSnapshot> = { ...previous.entries };
  const changes: ReviewStatusChange[] = [];

  for (const snap of current) {
    const prev = previous.entries[snap.key];
    if (!prev) {
      changes.push({
        snapshot: snap,
        previousRawStatus: null,
        isNew: true,
      });
    } else if (prev.rawStatus !== snap.rawStatus) {
      changes.push({
        snapshot: snap,
        previousRawStatus: prev.rawStatus,
        isNew: false,
      });
    }
    nextEntries[snap.key] = snap;
  }

  return {
    changes,
    nextState: {
      updatedAt: new Date().toISOString(),
      entries: nextEntries,
    },
  };
}
