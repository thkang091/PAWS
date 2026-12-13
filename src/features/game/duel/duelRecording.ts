import { cacheDirectory, deleteAsync } from "expo-file-system/legacy";
import { createDuelRequestId } from "../flow/duelRoomApi";

export type DuelRecording = Readonly<{
  id: string; uri: string; roomId: string; matchId: string; roundId: string;
  userId: string; dogId: string; durationSeconds: number;
}>;
const recordings = new Map<string, DuelRecording>();
const keyFor = (userId: string, roundId: string) => `${userId}:${roundId}`;

/** Only camera-generated files inside this app's cache can be removed. */
export function discardDuelVideo(uri: string): void {
  if (!cacheDirectory) return;
  try {
    const candidate = new URL(uri), directory = new URL("Camera/", cacheDirectory);
    const path = decodeURIComponent(candidate.pathname), root = decodeURIComponent(directory.pathname);
    if (candidate.protocol !== "file:" || candidate.host !== directory.host || candidate.search || candidate.hash ||
        !path.startsWith(root) || !/^[^/\\]+\.(mov|mp4)$/i.test(path.slice(root.length))) return;
    void deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  } catch { /* Cache eviction is best effort. */ }
}

export function rememberDuelRecording(value: Omit<DuelRecording, "id">): DuelRecording {
  if (!value.uri || !Number.isFinite(value.durationSeconds) || value.durationSeconds < 20 || value.durationSeconds > 60) throw new Error("Incomplete recording.");
  const key = keyFor(value.userId, value.roundId);
  const previous = recordings.get(key);
  const recording = Object.freeze({ ...value, id: createDuelRequestId() });
  recordings.set(key, recording);
  if (previous && previous.uri !== value.uri) discardDuelVideo(previous.uri);
  return recording;
}

export function getDuelRecording(userId: string, roundId: string, matchId: string, dogId: string): DuelRecording | null {
  const value = recordings.get(keyFor(userId, roundId));
  return value?.matchId === matchId && value.dogId === dogId ? value : null;
}

export function discardDuelRecordings(matchId: string, userId: string): void {
  for (const [key, value] of recordings) {
    if (value.matchId !== matchId || value.userId !== userId) continue;
    recordings.delete(key); discardDuelVideo(value.uri);
  }
}

export function discardDuelRecording(userId: string, roundId: string): void {
  const key = keyFor(userId, roundId), value = recordings.get(key);
  if (!value) return;
  recordings.delete(key); discardDuelVideo(value.uri);
}
