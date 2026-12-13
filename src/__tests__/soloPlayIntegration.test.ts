jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///paws/cache/", documentDirectory: "file:///paws/documents/", deleteAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() } }));

import { deleteAsync } from "expo-file-system/legacy";
import { createLongestHoldCapture } from "../features/game/flow/longestHoldCapture";
import { createSoloPlayRecordsStore } from "../features/game/flow/soloPlayRecords";
import { discardSoloRecording, getSoloRecording, saveSoloRecording, type SoloRecording } from "../features/game/flow/soloRecording";
import { soloTimeLimitSeconds } from "../features/game/flow/gameFlow";
import type { SoloGameConfig } from "../features/game/flow/soloGameVerification";

// Functional integration with simulated native clock/file and in-memory adapters.
// No pose frames, inference, judged results, physical camera, or native storage are used.
const owner = { userId: "play-user", dogId: "play-dog" };
const polygon = [{ x: .1, y: .1 }, { x: .9, y: .1 }, { x: .9, y: .9 }, { x: .1, y: .9 }];
const scenarios: ({ gameId: "longest-sit"; stance: "sit" | "down" } | { gameId: SoloGameConfig["gameId"]; config: SoloGameConfig })[] = [
  { gameId: "longest-sit", stance: "sit" }, { gameId: "longest-sit", stance: "down" },
  { gameId: "trick-combo", config: { gameId: "trick-combo", tricks: ["down", "stand", "sit"] } },
  { gameId: "spot-sprint", config: { gameId: "spot-sprint", targetPolygon: polygon, targetFrameSize: { width: 1920, height: 1080 } } },
  { gameId: "red-light-green-light", config: { gameId: "red-light-green-light", targetPolygon: polygon, targetFrameSize: { width: 1920, height: 1080 } } },
];
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
const cleanup: string[] = [];
function harness(scenario: typeof scenarios[number]) {
  const clip = deferred<{ uri: string }>(), clock = deferred<{ recording: boolean; videoElapsedMs: number; hostTimestampMs: number }>();
  const metadata = new Map<string, string>(), videos = new Map<string, number>();
  const storage = { getItem: jest.fn(async (key: string) => metadata.get(key) ?? null), setItem: jest.fn(async (key: string, value: string) => { metadata.set(key, value); }) };
  const files = { cacheDirectory: "file:///paws/cache/", documentDirectory: "file:///paws/documents/",
    getInfoAsync: jest.fn(async (uri: string) => videos.has(uri) ? { exists: true, isDirectory: false, size: videos.get(uri)! } : { exists: false }),
    makeDirectoryAsync: jest.fn(async () => {}), copyAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => { videos.set(to, videos.get(from)!); }),
    deleteAsync: jest.fn(async (uri: string) => { videos.delete(uri); }) };
  let recording: SoloRecording | undefined;
  const stop = jest.fn(), discard = jest.fn();
  const onComplete = jest.fn((video, timing) => {
    const identity = { ...owner, recordedAt: "2026-11-13T12:00:00.000Z", captureSource: "expo-camera-paws-v1" as const };
    recording = saveSoloRecording({ uri: video.uri, gameId: scenario.gameId, target: "mat", durationSeconds: timing.elapsedSeconds,
      ...(scenario.gameId === "longest-sit" ? { hold: { ...timing, ...identity, stance: scenario.stance } }
        : { solo: { ...timing, ...identity, config: scenario.config } }) });
    cleanup.push(recording.id);
  });
  const round = createLongestHoldCapture({ timeLimit: soloTimeLimitSeconds(scenario.gameId), record: () => clip.promise, stop,
    markCue: () => clock.promise, onDiscard: discard, onComplete });
  return { round, clip, clock, stop, discard, onComplete, videos, storage, files, recording: () => recording,
    store: createSoloPlayRecordsStore(storage, files) };
}
beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); });
afterEach(() => { for (const id of cleanup.splice(0)) discardSoloRecording(id); jest.clearAllTimers(); jest.useRealTimers(); });

test.each(scenarios)("$gameId full timer round becomes a durable unverified play without a judged result", async scenario => {
  const h = harness(scenario); h.round.start(); h.round.recordingStarted(); jest.advanceTimersByTime(3000);
  jest.advanceTimersByTime(100); h.clock.resolve({ recording: true, videoElapsedMs: 3100, hostTimestampMs: 3100 }); await flush();
  jest.advanceTimersByTime(19999); expect(h.onComplete).not.toHaveBeenCalled(); expect(h.stop).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1); expect(h.stop).toHaveBeenCalledTimes(1); expect(h.round.getSnapshot().phase).toBe("finishing");
  const uri = `file:///paws/cache/Camera/${scenario.gameId}.mov`; h.videos.set(uri, 8192);
  h.clip.resolve({ uri }); await flush();
  expect(h.onComplete).toHaveBeenCalledTimes(1);
  const input = h.recording()!; expect(getSoloRecording(input.id)).toBe(input);
  expect(input.hold ?? input.solo).toMatchObject({ capped: true, elapsedSeconds: 20, cueVideoMs: 3100, cueUncertaintyMs: 350 });
  const saved = await h.store.save(input, owner, 23400);
  expect(saved).toMatchObject({ gameId: scenario.gameId, verificationStatus: "unverified", scoreMs: null, localOnly: true, roundDurationMs: 20000 });
  discardSoloRecording(input.id); h.videos.delete(uri);
  expect(deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
  expect(deleteAsync).not.toHaveBeenCalledWith(saved.videoUri, expect.anything());
  expect(h.videos.has(saved.videoUri)).toBe(true);
  const reloaded = createSoloPlayRecordsStore(h.storage, h.files);
  expect(await reloaded.list(owner, scenario.gameId)).toEqual([saved]);
  expect(await reloaded.get(owner, input.id)).toEqual(saved);
  expect(await reloaded.save(input, owner, 23400)).toEqual(saved);
  expect(h.files.copyAsync).toHaveBeenCalledTimes(1);
  expect(await reloaded.list({ ...owner, dogId: "another-dog" })).toEqual([]);
});

test.each(scenarios)("$gameId mid-round stop discards a late file and never enters review or play storage", async scenario => {
  const h = harness(scenario); h.round.start(); h.round.recordingStarted(); jest.advanceTimersByTime(3000);
  h.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  jest.advanceTimersByTime(6000); h.round.interrupt(); jest.advanceTimersByTime(20000);
  const uri = `file:///paws/cache/Camera/aborted-${scenario.gameId}.mov`; h.clip.resolve({ uri }); await flush();
  expect(h.discard).toHaveBeenCalledWith(uri); expect(h.onComplete).not.toHaveBeenCalled(); expect(h.recording()).toBeUndefined();
  expect(h.storage.setItem).not.toHaveBeenCalled(); expect(h.files.copyAsync).not.toHaveBeenCalled(); expect(await h.store.list(owner)).toEqual([]);
  h.round.reset(); expect(h.round.getSnapshot()).toMatchObject({ phase: "setup", elapsed: 0, capturePending: false });
});
