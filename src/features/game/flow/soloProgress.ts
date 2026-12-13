import type { SoloPlayGameId, SoloPlayRecord } from "./soloPlayRecords";
import { scoreSoloVideo } from "./soloScore100";

export type SoloGameProgress = Readonly<{
  plays: number;
  /** Highest verified 0–100 score, or null when no round has a score yet. */
  best: number | null;
  lastAt: string | null;
}>;

export type SoloProgress = Readonly<{
  byGame: Readonly<Partial<Record<SoloPlayGameId, SoloGameProgress>>>;
  totalPlays: number;
  weekPlays: number;
  best: number | null;
  latest: SoloPlayRecord | null;
}>;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Points a saved record earned, using the same rule the record screen shows. */
export function soloRecordPoints(record: SoloPlayRecord): number | null {
  if (!record.verification) return null;
  return scoreSoloVideo(record.verification.context, record.verification.assessment).points;
}

/** Summarise local play records for the Solo screens. Pure, so it is easy to test. */
export function summarizeSoloProgress(records: readonly SoloPlayRecord[], nowMs: number): SoloProgress {
  const byGame: Partial<Record<SoloPlayGameId, SoloGameProgress>> = {};
  let best: number | null = null, weekPlays = 0, latest: SoloPlayRecord | null = null;
  for (const record of records) {
    const points = soloRecordPoints(record);
    const current = byGame[record.gameId] ?? { plays: 0, best: null, lastAt: null };
    byGame[record.gameId] = {
      plays: current.plays + 1,
      best: points === null ? current.best : Math.max(current.best ?? 0, points),
      lastAt: !current.lastAt || record.recordedAt > current.lastAt ? record.recordedAt : current.lastAt,
    };
    if (points !== null) best = Math.max(best ?? 0, points);
    const at = Date.parse(record.recordedAt);
    if (Number.isFinite(at) && nowMs - at < WEEK_MS && at <= nowMs) weekPlays += 1;
    if (!latest || record.recordedAt > latest.recordedAt) latest = record;
  }
  return { byGame, totalPlays: records.length, weekPlays, best, latest };
}

export const EMPTY_SOLO_PROGRESS: SoloProgress = { byGame: {}, totalPlays: 0, weekPlays: 0, best: null, latest: null };
