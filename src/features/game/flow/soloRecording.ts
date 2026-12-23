import { cacheDirectory, deleteAsync } from "expo-file-system/legacy";
import type { PlayGameId } from "./gameFlow";
import type { HoldCaptureTiming } from "./longestHoldCapture";
import type { SoloVideoTargetReference } from "./soloVideoVerification";
import { validateSoloGameConfig, type SoloGameConfig, type SoloVerifiedGameId } from "./soloGameVerification";

export type SoloRecording = {
  id: string;
  uri: string;
  gameId: PlayGameId;
  target: string;
  durationSeconds: number;
  /** Entered for gold: chosen before the round, so a take cannot be paid for after seeing how it went. */
  entry?: "silver";
  solo?: HoldCaptureTiming & {
    config: SoloGameConfig;
    /** Where the mat was in this video at the start signal. */
    targetReference?: SoloVideoTargetReference;
    userId: string;
    dogId: string;
    recordedAt: string;
    captureSource: "expo-camera-paws-v1";
  };
  hold?: HoldCaptureTiming & {
    stance: "sit" | "down";
    userId: string;
    dogId: string;
    recordedAt: string;
    captureSource: "expo-camera-paws-v1";
  };
};

let currentRecording: SoloRecording | null = null;
let sequence = 0;
const recentConfigs = new Map<SoloVerifiedGameId, SoloGameConfig>();
const silverEntries = new Set<PlayGameId>();
const retainedRecordings = new Map<string, { recording: SoloRecording; readers: number }>();
const videoReaders = new Map<string, number>();
const deferredDeletes = new Set<string>();

/** Keeps a submitted camera file alive across review navigation and new captures.
 * Release only after every upload/copy using the file has settled. */
export function retainSoloRecording(id: string, expectedUri?: string): () => void {
  const previous = retainedRecordings.get(id);
  const recording = previous?.recording ?? (currentRecording?.id === id ? currentRecording : null);
  if (!recording) throw new Error("This recording is no longer available. Retake the round.");
  if (expectedUri !== undefined && recording.uri !== expectedUri) throw new Error("The submitted video does not match this recording.");
  retainedRecordings.set(id, { recording, readers: (previous?.readers ?? 0) + 1 });
  videoReaders.set(recording.uri, (videoReaders.get(recording.uri) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const entry = retainedRecordings.get(id);
    if (entry && entry.readers > 1) entry.readers--;
    else retainedRecordings.delete(id);
    const readers = (videoReaders.get(recording.uri) ?? 1) - 1;
    if (readers > 0) videoReaders.set(recording.uri, readers);
    else {
      videoReaders.delete(recording.uri);
      if (deferredDeletes.delete(recording.uri) && currentRecording?.uri !== recording.uri) deleteSoloVideo(recording.uri);
    }
  };
}

/** Session-only setup choices, never route-supplied evidence or a saved score. */
export function rememberSoloGameConfig(config: SoloGameConfig): void {
  if (!validateSoloGameConfig(config).valid) return;
  recentConfigs.set(config.gameId, Object.freeze({ ...config,
    tricks: config.tricks ? Object.freeze([...config.tricks]) : undefined,
    targetFrameSize: config.targetFrameSize ? Object.freeze({ ...config.targetFrameSize }) : undefined,
    targetPolygon: config.targetPolygon ? Object.freeze(config.targetPolygon.map(point => Object.freeze({ ...point }))) : undefined,
  }));
}

export function getRememberedSoloGameConfig(gameId: SoloVerifiedGameId): SoloGameConfig | null {
  return recentConfigs.get(gameId) ?? null;
}

/** Whether the next round of a game is entered with silver. Kept for this app session only. */
export function setSoloSilverEntry(gameId: PlayGameId, on: boolean): void {
  if (on) silverEntries.add(gameId); else silverEntries.delete(gameId);
}

export function hasSoloSilverEntry(gameId: PlayGameId): boolean {
  return silverEntries.has(gameId);
}

// Only files created by Expo Camera in this app's cache may be removed here.
// Route parameters never become file paths; review screens look up an opaque ID.
export function deleteSoloVideo(uri: string): void {
  if (videoReaders.has(uri)) { deferredDeletes.add(uri); return; }
  if (!cacheDirectory) return;
  try {
    const video = new URL(uri);
    const cameraDirectory = new URL("Camera/", cacheDirectory);
    const pathname = decodeURIComponent(video.pathname);
    const directory = decodeURIComponent(cameraDirectory.pathname);
    const filename = pathname.slice(directory.length);
    if (video.protocol !== "file:" || video.host !== cameraDirectory.host ||
      video.search || video.hash || !pathname.startsWith(directory) ||
      !/^[^/\\]+\.(mov|mp4)$/i.test(filename)) return;
    void deleteAsync(uri, { idempotent: true }).catch(() => {
      // Cache eviction is best effort; the operating system can reclaim it later.
    });
  } catch {
    // Ignore malformed URIs and cache cleanup failures.
  }
}

export function saveSoloRecording(input: Omit<SoloRecording, "id" | "entry">): SoloRecording {
  if (!input.uri || !Number.isFinite(input.durationSeconds) || input.durationSeconds <= 0) {
    throw new Error("The recording could not be saved for review.");
  }
  const previous = currentRecording;
  const recording: SoloRecording = { ...input, id: `solo-${Date.now().toString(36)}-${++sequence}`,
    ...(silverEntries.has(input.gameId) ? { entry: "silver" } : {}) };
  currentRecording = recording;
  if (previous && previous.uri !== recording.uri) deleteSoloVideo(previous.uri);
  return recording;
}

export function getSoloRecording(id: string | undefined): SoloRecording | null {
  return id && currentRecording?.id === id ? currentRecording : null;
}

export function discardSoloRecording(id: string): void {
  if (currentRecording?.id !== id) return;
  const recording = currentRecording;
  currentRecording = null;
  deleteSoloVideo(recording.uri);
}
