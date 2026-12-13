jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///paws/cache/", deleteAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() } }));

import type { HoldPoseAnalysis, HoldPoseFrame } from "../../modules/paws-pose";
import { createLongestHoldCapture, type HoldCaptureTiming } from "../features/game/flow/longestHoldCapture";
import { createLongestHoldRecordsStore } from "../features/game/flow/longestHoldRecords";
import { verifyLongestHold } from "../features/game/flow/longestHoldVerification";
import { createSoloGameRecordsStore } from "../features/game/flow/soloGameRecords";
import { verifySoloGame, type SoloGameConfig, type SoloTrick } from "../features/game/flow/soloGameVerification";
import { discardSoloRecording, getSoloRecording, saveSoloRecording, type SoloRecording } from "../features/game/flow/soloRecording";
import { soloTimeLimitSeconds, type PlayGameId } from "../features/game/flow/gameFlow";
import { isCompleteSoloRound } from "../features/game/flow/soloRoundCompletion";

// SYNTHETIC FUNCTIONAL INTEGRATION: real capture controller, recording registry,
// verifier and storage code; mocked native clock/video and filesystem/storage.
// These tests do not run React Native screens, Apple Vision, or an iPhone camera.
// The side-view pose/fixed-image movement fixtures are legacy algorithm inputs,
// not examples or validation of the required handheld frontal 0–60 degree capture.
const scope = { userId: "integration-user", dogId: "integration-dog" };
const recordedAt = "2026-11-11T12:00:00.000Z";
const polygon = (left: number, top: number, right: number, bottom: number) =>
  [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
const frameSize = { width: 1000, height: 1000 };
const combo: SoloGameConfig = { gameId: "trick-combo", tricks: ["sit", "down", "stand"] };
const zone: SoloGameConfig = { gameId: "spot-sprint", targetPolygon: polygon(.1, .1, .9, .9), targetFrameSize: frameSize };
const finish: SoloGameConfig = { gameId: "red-light-green-light", targetPolygon: polygon(.65, .2, .95, .9), targetFrameSize: frameSize };

type Scenario = { name: string; gameId: PlayGameId; stance?: "sit" | "down"; config?: SoloGameConfig };
const scenarios: Scenario[] = [
  { name: "Longest Sit", gameId: "longest-sit", stance: "sit" },
  { name: "Longest Down", gameId: "longest-sit", stance: "down" },
  { name: "Trick Combo", gameId: "trick-combo", config: combo },
  { name: "Spot", gameId: "spot-sprint", config: zone },
  { name: "Red/Green", gameId: "red-light-green-light", config: finish },
];
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
const cleanup: string[] = [];

function posture(timestampMs: number, pose: SoloTrick): HoldPoseFrame {
  const points = pose === "sit"
    ? { neck: [.4, .25], tailBottom: [.65, .65], FrontElbow: [.4, .42], FrontKnee: [.4, .62], FrontPaw: [.4, .8], BackElbow: [.61, .65], BackKnee: [.68, .7], BackPaw: [.7, .8] }
    : pose === "down"
      ? { neck: [.4, .67], tailBottom: [.7, .73], FrontElbow: [.42, .76], FrontKnee: [.39, .78], FrontPaw: [.36, .8], BackElbow: [.68, .75], BackKnee: [.72, .78], BackPaw: [.76, .8] }
      : { neck: [.4, .3], tailBottom: [.7, .31], FrontElbow: [.4, .47], FrontKnee: [.4, .64], FrontPaw: [.4, .8], BackElbow: [.7, .48], BackKnee: [.7, .64], BackPaw: [.7, .8] };
  const keypoints: HoldPoseFrame["keypoints"] = {};
  for (const [name, [x, y]] of Object.entries(points)) {
    for (const key of name === "neck" || name === "tailBottom" ? [name] : [`left${name}`, `right${name}`]) {
      keypoints[key] = { x, y, confidence: .95 };
    }
  }
  return { timestampMs, state: "pose", animalCount: 1, frameWidth: 1000, frameHeight: 1000, keypoints };
}
function rawVideo(scenario: Scenario, timing: HoldCaptureTiming): HoldPoseAnalysis {
  const durationMs = timing.cueVideoMs + timing.elapsedSeconds * 1000 + 300;
  const frames = Array.from({ length: Math.floor(durationMs / 125) + 1 }, (_, index) => {
    const timestampMs = index * 125, elapsed = timestampMs - timing.cueVideoMs;
    if (scenario.gameId !== "red-light-green-light") return posture(timestampMs, scenario.stance ??
      (scenario.gameId === "trick-combo" ? elapsed < 1000 ? "sit" : elapsed < 2000 ? "down" : "stand" : "sit"));
    // Synthetic spatial motion: outside during first green/red, then approach on
    // the next certain green. Six actual spatial anchors suffice for this rule.
    const dx = Math.min(.6, Math.max(0, elapsed - 5500) / 1500 * .6);
    const points = { neck: [.1 + dx, .3], tailBottom: [.2 + dx, .4],
      leftFrontPaw: [.1 + dx, .8], rightFrontPaw: [.1 + dx, .8], leftBackPaw: [.2 + dx, .8], rightBackPaw: [.2 + dx, .8] };
    return { timestampMs, state: "pose" as const, animalCount: 1, frameWidth: 1000, frameHeight: 1000,
      keypoints: Object.fromEntries(Object.entries(points).map(([name, [x, y]]) => [name, { x, y, confidence: .95 }])) };
  });
  return { version: 1, source: "apple-vision-animal-pose-v1", durationMs, sampleIntervalMs: 125, frames };
}
function harness(scenario: Scenario) {
  const clip = deferred<{ uri: string }>();
  const clock = deferred<{ recording: boolean; videoElapsedMs: number; hostTimestampMs: number }>();
  let recording: SoloRecording | undefined;
  const discarded = jest.fn(), stop = jest.fn();
  const round = createLongestHoldCapture({ timeLimit: soloTimeLimitSeconds(scenario.gameId),
    record: () => clip.promise, stop, markCue: () => clock.promise, onDiscard: discarded,
    onComplete: (video, timing) => {
      recording = saveSoloRecording({ uri: video.uri, gameId: scenario.gameId, target: "mat", durationSeconds: timing.elapsedSeconds,
        ...(scenario.stance ? { hold: { ...timing, ...scope, stance: scenario.stance, recordedAt, captureSource: "expo-camera-paws-v1" as const } }
          : { solo: { ...timing, ...scope, config: scenario.config!, recordedAt, captureSource: "expo-camera-paws-v1" as const } }) });
      cleanup.push(recording.id);
    },
  });
  return { round, clip, clock, discarded, stop, recording: () => recording };
}
function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: jest.fn(async (key: string) => values.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { values.set(key, value); }) };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => { for (const id of cleanup.splice(0)) discardSoloRecording(id); jest.clearAllTimers(); jest.useRealTimers(); });

test.each(scenarios)("$name: only a complete 20-second capture reaches review, bounded verification, failed-save retry and reload", async scenario => {
  const test = harness(scenario);
  expect(soloTimeLimitSeconds(scenario.gameId)).toBe(20);
  test.round.start(); test.round.recordingStarted();
  jest.advanceTimersByTime(3000);
  expect(test.round.getSnapshot().phase).toBe("cueing");
  jest.advanceTimersByTime(100);
  test.clock.resolve({ recording: true, videoElapsedMs: 3100, hostTimestampMs: 3100 }); await flush();
  jest.advanceTimersByTime(19999);
  expect(test.stop).not.toHaveBeenCalled(); expect(test.recording()).toBeUndefined();
  jest.advanceTimersByTime(1);
  expect(test.round.getSnapshot()).toMatchObject({ phase: "finishing", elapsed: 20 });
  expect(test.stop).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(300);
  expect(test.recording()).toBeUndefined();
  test.clip.resolve({ uri: `file:///paws/cache/Camera/${scenario.gameId}-${scenario.stance ?? "round"}.mov` }); await flush();
  const recorded = test.recording()!;
  expect(getSoloRecording(recorded.id)).toBe(recorded);
  expect(recorded.gameId).toBe(scenario.gameId);
  const timing = recorded.hold ?? recorded.solo!;
  expect(timing).toMatchObject({ ...scope, cueVideoMs: 3100, cueUncertaintyMs: 350, elapsedSeconds: 20, capped: true });
  expect(isCompleteSoloRound(timing)).toBe(true);
  const analysis = rawVideo(scenario, timing);
  expect(isCompleteSoloRound(timing, analysis.durationMs)).toBe(true);
  const endVideoMs = timing.cueVideoMs + 20000;
  const adapter = memoryStorage();
  // A failed write must leave no saved result, while retry reuses the same
  // original verifier object and clip ID instead of fabricating a score.
  adapter.setItem.mockRejectedValueOnce(new Error("Synthetic disk-full failure"));
  if (recorded.hold) {
    const checked = verifyLongestHold({ stance: recorded.hold.stance,
      cueVideoMs: timing.cueVideoMs + timing.cueUncertaintyMs, endVideoMs, capped: timing.capped, allowTruncatedHold: true, analysis });
    expect(checked.status).toBe("verified");
    expect(checked.startMs).toBeGreaterThanOrEqual(3450);
    expect(checked.endMs).toBeLessThanOrEqual(endVideoMs);
    expect(checked.heldMs).toBeLessThan(20000);
    const store = createLongestHoldRecordsStore(adapter), input = { recordingId: recorded.id, result: checked, recordedAt };
    await expect(store.save(scope, input)).rejects.toThrow("disk-full");
    expect((await store.load(scope)).records).toHaveLength(0);
    const saved = await store.save(scope, input);
    expect(saved.record).toMatchObject({ ...scope, recordingId: recorded.id, stance: scenario.stance, heldMs: checked.heldMs });
    expect((await store.save(scope, input)).alreadySaved).toBe(true);
    expect((await createLongestHoldRecordsStore(adapter).load(scope)).records).toEqual(saved.records);
    expect((await store.load({ ...scope, dogId: "different-dog" })).records).toHaveLength(0);
  } else {
    const checked = verifySoloGame({ config: recorded.solo!.config, cueVideoMs: timing.cueVideoMs,
      cueUncertaintyMs: timing.cueUncertaintyMs, endVideoMs, analysis });
    expect(checked.status).toBe("verified");
    expect(checked.endMs).toBeLessThanOrEqual(endVideoMs);
    if (scenario.gameId === "spot-sprint") expect(checked.startMs).toBeGreaterThanOrEqual(3450);
    else expect(checked.startMs).toBe(3100); // Gating cannot make speed scores artificially faster.
    const store = createSoloGameRecordsStore(adapter), input = { recordingId: recorded.id, result: checked, recordedAt };
    await expect(store.save(scope, input)).rejects.toThrow("disk-full");
    expect((await store.load(scope)).records).toHaveLength(0);
    const saved = await store.save(scope, input);
    expect(saved.record).toMatchObject({ ...scope, recordingId: recorded.id, gameId: scenario.gameId, config: scenario.config, scoreMs: checked.scoreMs });
    expect((await store.save(scope, input)).alreadySaved).toBe(true);
    expect((await createSoloGameRecordsStore(adapter).load(scope)).records).toEqual(saved.records);
    expect((await store.load({ ...scope, userId: "different-user" })).records).toHaveLength(0);
  }
});

test.each(scenarios)("$name: mid-round Stop discards even a delayed file and never creates a review recording", async scenario => {
  const test = harness(scenario);
  test.round.start(); test.round.recordingStarted(); jest.advanceTimersByTime(3000);
  test.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  // The actual Stop handler interrupts before navigating to the preceding ready
  // route. A later camera entry resets this controller; navigation is not mocked
  // here as a claim that the React Native screen was exercised.
  jest.advanceTimersByTime(6000); test.round.interrupt();
  expect(test.round.getSnapshot()).toMatchObject({ phase: "interrupted", capturePending: true });
  expect(test.stop).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(20000);
  test.clip.resolve({ uri: `file:///paws/cache/Camera/aborted-${scenario.gameId}.mov` }); await flush();
  expect(test.recording()).toBeUndefined();
  expect(test.discarded).toHaveBeenCalledWith(`file:///paws/cache/Camera/aborted-${scenario.gameId}.mov`);
  expect(test.round.getSnapshot()).toMatchObject({ phase: "interrupted", capturePending: false });
  test.round.reset();
  expect(test.round.getSnapshot()).toMatchObject({ phase: "setup", elapsed: 0, capturePending: false });
});

test("cancelled capture cannot create a review ID, and a later retake owns its own metadata", async () => {
  const cancelled = harness(scenarios[0]);
  cancelled.round.start(); cancelled.round.recordingStarted(); jest.advanceTimersByTime(1000); cancelled.round.reset();
  cancelled.clip.resolve({ uri: "file:///paws/cache/Camera/cancelled.mov" }); await flush();
  expect(cancelled.recording()).toBeUndefined();
  expect(cancelled.discarded).toHaveBeenCalledTimes(1);
  const retake = harness(scenarios[2]);
  retake.round.start(); retake.round.recordingStarted(); jest.advanceTimersByTime(3000);
  retake.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 7000 }); await flush();
  jest.advanceTimersByTime(20000);
  retake.clip.resolve({ uri: "file:///paws/cache/Camera/retake.mov" }); await flush();
  expect(retake.recording()).toMatchObject({ gameId: "trick-combo", solo: { config: combo, ...scope } });
  expect(retake.recording()).not.toHaveProperty("hold");
  expect(getSoloRecording(retake.recording()!.id)?.uri).toBe("file:///paws/cache/Camera/retake.mov");
});
