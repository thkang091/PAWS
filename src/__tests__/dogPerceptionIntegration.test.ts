import {
  createAppleVisionDogPoseProvider, normalizeAppleVisionFrame, normalizeDogPoseAnalysis, isSupportedDogPoseSource,
} from "../features/dog-perception/provider";
import { DOG_JOINT_NAMES, DOG_POSE_SCHEMA, type AppleVisionPoseAnalysis, type DogPoseFrame } from "../features/dog-perception/types";
import * as posture from "../features/dog-perception/posture";
import * as spatial from "../features/dog-perception/spatial";
import { createLongestHoldLive } from "../features/game/flow/longestHoldLive";
import { createSoloComboLiveTracker } from "../features/game/flow/soloComboLive";
import { verifyLongestHold } from "../features/game/flow/longestHoldVerification";
import { verifySoloGame } from "../features/game/flow/soloGameVerification";
import { createLongestHoldRecordsStore } from "../features/game/flow/longestHoldRecords";
import { createSoloGameRecordsStore } from "../features/game/flow/soloGameRecords";

// SYNTHETIC INTEGRATION CONTRACTS, never Apple Vision accuracy measurements.
// Hand-authored side-view posture and fixed-image motion fixtures below retain
// legacy algorithm/timing/storage invariants only. They do not represent or
// validate normal handheld frontal capture at 0–60 degrees pitch.
const frame = (): DogPoseFrame => ({ timestampMs: 125, frameWidth: 1920, frameHeight: 1080,
  animalCount: 1, state: "pose", keypoints: { neck: { x: .4, y: .25, confidence: .9 },
    tailBottom: { x: .65, y: .65, confidence: .8 } } });
const rawAnalysis = (): AppleVisionPoseAnalysis => ({ version: 1, source: "apple-vision-animal-pose-v1",
  durationMs: 1000, sampleIntervalMs: 125, frames: [frame()] });

function postureFrame(timestampMs: number, pose: "sit" | "down" | "stand"): DogPoseFrame {
  const points = pose === "sit"
    ? { neck: [.4, .25], tailBottom: [.65, .65], FrontElbow: [.4, .42], FrontKnee: [.4, .62], FrontPaw: [.4, .8], BackElbow: [.61, .65], BackKnee: [.68, .7], BackPaw: [.7, .8] }
    : pose === "down"
      ? { neck: [.4, .67], tailBottom: [.7, .73], FrontElbow: [.42, .76], FrontKnee: [.39, .78], FrontPaw: [.36, .8], BackElbow: [.68, .75], BackKnee: [.72, .78], BackPaw: [.76, .8] }
      : { neck: [.4, .3], tailBottom: [.7, .31], FrontElbow: [.4, .47], FrontKnee: [.4, .64], FrontPaw: [.4, .8], BackElbow: [.7, .48], BackKnee: [.7, .64], BackPaw: [.7, .8] };
  const keypoints: DogPoseFrame["keypoints"] = {};
  for (const [name, [x, y]] of Object.entries(points)) {
    for (const joint of name === "neck" || name === "tailBottom" ? [name] : [`left${name}`, `right${name}`]) {
      keypoints[joint] = { x, y, confidence: .95 };
    }
  }
  return { timestampMs, state: "pose", animalCount: 1, frameWidth: 1000, frameHeight: 1000, keypoints };
}

afterEach(() => jest.restoreAllMocks());

test("native live events and recorded video produce the same anatomical observation", async () => {
  const raw = rawAnalysis();
  const bridge = { isHoldAvailable: jest.fn().mockResolvedValue(true), extractHoldFromVideo: jest.fn().mockResolvedValue(raw) };
  const provider = createAppleVisionDogPoseProvider(bridge);
  expect(await provider.isAvailable()).toBe(true);
  const analysis = await provider.extractFromVideo({ videoUri: "file:///dog.mov", targetFps: 8 });
  expect(bridge.extractHoldFromVideo).toHaveBeenCalledWith({ videoUri: "file:///dog.mov", targetFps: 8 });
  expect(analysis).toMatchObject({ schema: DOG_POSE_SCHEMA, version: 1, sourceVersion: 1, source: provider.id });
  expect(analysis.frames[0]).toEqual(normalizeAppleVisionFrame(raw.frames[0]));
  expect(provider.normalizeLiveFrame(raw.frames[0])).toEqual(analysis.frames[0]);
  expect(analysis.frames[0].keypoints).not.toHaveProperty("leftFrontPaw");
  expect(normalizeDogPoseAnalysis(analysis)).toEqual(analysis);
});

test("canonical schema requires a known provider and exact source version", () => {
  const canonical = normalizeDogPoseAnalysis(rawAnalysis())!;
  expect(isSupportedDogPoseSource(canonical.source)).toBe(true);
  expect(isSupportedDogPoseSource("custom-unreviewed-model")).toBe(false);
  expect(isSupportedDogPoseSource(undefined)).toBe(false);
  for (const patch of [{ source: "custom-unreviewed-model" }, { version: 2 }, { sourceVersion: 2 },
    { schema: "paws-dog-anatomy-v2" }, { schema: DOG_POSE_SCHEMA, sourceVersion: undefined }]) {
    expect(normalizeDogPoseAnalysis({ ...canonical, ...patch })).toBeNull();
  }
  expect(normalizeDogPoseAnalysis({ ...rawAnalysis(), source: "legacy-pose-v1" })).toBeNull();
});

test("experimental crop evidence cannot borrow baseline Apple provenance or be silently normalized", async () => {
  const baseline = rawAnalysis(), canonical = normalizeDogPoseAnalysis(baseline)!;
  const markers = [{ experimental: true }, { experimental: false }, { experimental: null },
    { preprocessingVersion: "dog-detector-crop-v1" }, { preprocessingVersion: "" }, { preprocessingVersion: null }];
  expect(canonical).not.toBeNull();
  for (const marker of markers) {
    expect(normalizeDogPoseAnalysis({ ...baseline, ...marker })).toBeNull();
    expect(normalizeDogPoseAnalysis({ ...canonical, ...marker })).toBeNull();
  }
  const provider = createAppleVisionDogPoseProvider({ isHoldAvailable: async () => true,
    extractHoldFromVideo: async () => ({ ...baseline, experimental: true, preprocessingVersion: "dog-detector-crop-v1" }) });
  await expect(provider.extractFromVideo({ videoUri: "file:///dog.mov" })).rejects.toThrow("unsupported dog-pose evidence");
});

test("all 19 anatomical joints retain coordinates and legacy training proxies are rejected", () => {
  const native = frame();
  native.keypoints = Object.fromEntries(DOG_JOINT_NAMES.map(name => [name, { x: .3, y: .7, confidence: .6 }]));
  expect(normalizeAppleVisionFrame(native)?.keypoints).toEqual(native.keypoints);
  expect(DOG_JOINT_NAMES).toHaveLength(19);
  expect(normalizeAppleVisionFrame({ ...native, keypoints: { ...native.keypoints,
    left_shoulder: { x: .4, y: .2, confidence: .9 } } })).toBeNull();
});

test("missing observations, multiple animals and decode failures remain in the timeline", () => {
  const raw = rawAnalysis();
  raw.frames.push({ ...frame(), timestampMs: 250, state: "unknown", animalCount: 2, keypoints: {} },
    { ...frame(), timestampMs: 375, state: "unknown", animalCount: 0, frameWidth: 0, frameHeight: 0, keypoints: {} });
  const canonical = normalizeDogPoseAnalysis(raw)!;
  expect(canonical.frames).toHaveLength(3);
  expect(canonical.frames.map(f => f.timestampMs)).toEqual([125, 250, 375]);
  expect(canonical.frames[1]).toMatchObject({ state: "unknown", animalCount: 2, keypoints: {} });
  expect(canonical.frames[2]).toMatchObject({ state: "unknown", frameWidth: 0, frameHeight: 0 });
});

test("adapted evidence is detached from mutable native objects", () => {
  const raw = rawAnalysis(), canonical = normalizeDogPoseAnalysis(raw)!;
  raw.frames[0].keypoints.neck.x = .99;
  raw.frames.push(frame());
  expect(canonical.frames[0].keypoints.neck.x).toBe(.4);
  expect(canonical.frames).toHaveLength(1);
  expect(Object.isFrozen(canonical)).toBe(true);
  expect(Object.isFrozen(canonical.frames)).toBe(true);
  expect(Object.isFrozen(canonical.frames[0].keypoints.neck)).toBe(true);
});

test("corrupt samples and unsupported native responses cannot become usable evidence", async () => {
  for (const patch of [{ timestampMs: NaN }, { frameWidth: -1 }, { state: "success" }, { animalCount: .5 }]) {
    expect(normalizeAppleVisionFrame({ ...frame(), ...patch })).toBeNull();
  }
  const provider = createAppleVisionDogPoseProvider({ isHoldAvailable: async () => { throw new Error("unavailable"); },
    extractHoldFromVideo: async () => ({ ...rawAnalysis(), source: "unreviewed" }) });
  expect(await provider.isAvailable()).toBe(false);
  await expect(provider.extractFromVideo({ videoUri: "file:///dog.mov" })).rejects.toThrow("unsupported dog-pose evidence");
});

test("one invalid known landmark is omitted without erasing the clip or other observations", () => {
  const raw = rawAnalysis();
  raw.frames[0].keypoints.nose = { x: 1.01, y: .3, confidence: .9 };
  raw.frames[0].keypoints.leftEye = { x: .5, y: .3, confidence: NaN };
  raw.frames[0].keypoints.rightEye = { x: .5, y: .3, confidence: 1.1 };
  const result = normalizeDogPoseAnalysis(raw)!;
  expect(result.frames).toHaveLength(1);
  expect(result.frames[0]).toMatchObject({ timestampMs: 125, state: "pose" });
  expect(Object.keys(result.frames[0].keypoints)).toEqual(["neck", "tailBottom"]);
  expect(result.frames[0].keypoints.neck).toEqual(raw.frames[0].keypoints.neck);
  // Corruption of a required landmark remains missing for the classifier.
  raw.frames[0].keypoints.neck.confidence = Infinity;
  expect(normalizeDogPoseAnalysis(raw)?.frames[0].keypoints).not.toHaveProperty("neck");
});

test("the Hold and Combo live guides and saved-video verifiers use the shared posture module", () => {
  const shared = jest.spyOn(posture, "classifyDogPosture");
  const hold: AppleVisionPoseAnalysis = { ...rawAnalysis(),
    frames: Array.from({ length: 9 }, (_, i) => postureFrame(i * 125, "sit")) };
  const liveHold = createLongestHoldLive("sit");
  hold.frames.forEach(sample => liveHold.accept(sample));
  expect(liveHold.getSnapshot()).toBe("holding");
  expect(shared).toHaveBeenCalled();
  shared.mockClear();
  const holdInput = { stance: "sit" as const, cueVideoMs: 0, endVideoMs: 1000, capped: true };
  const rawHold = verifyLongestHold({ ...holdInput, analysis: hold });
  expect(rawHold.status).toBe("verified");
  expect(shared).toHaveBeenCalled();
  expect(verifyLongestHold({ ...holdInput, analysis: normalizeDogPoseAnalysis(hold)! })).toEqual(rawHold);

  const tricks = ["sit", "down", "stand"] as const;
  const combo: AppleVisionPoseAnalysis = { ...rawAnalysis(), durationMs: 2250,
    frames: Array.from({ length: 19 }, (_, i) => postureFrame(i * 125, i < 6 ? "sit" : i < 12 ? "down" : "stand")) };
  shared.mockClear();
  const liveCombo = createSoloComboLiveTracker(tricks);
  combo.frames.forEach(sample => liveCombo.push(sample));
  expect(liveCombo.getSnapshot()).toMatchObject({ completedTricks: 3, status: "complete" });
  expect(shared).toHaveBeenCalled();
  shared.mockClear();
  const comboInput = { config: { gameId: "trick-combo" as const, tricks }, cueVideoMs: 0, endVideoMs: 2250 };
  const rawCombo = verifySoloGame({ ...comboInput, analysis: combo });
  expect(rawCombo.status).toBe("verified");
  expect(shared).toHaveBeenCalled();
  expect(verifySoloGame({ ...comboInput, analysis: normalizeDogPoseAnalysis(combo)! })).toEqual(rawCombo);
});

test("an invalid live sample interrupts Hold without bridging the dwell across missing evidence", () => {
  const live = createLongestHoldLive("sit");
  [0, 125, 250, 375, 500].forEach(time => live.accept(postureFrame(time, "sit")));
  expect(live.getSnapshot()).toBe("waiting");
  expect(normalizeAppleVisionFrame({ ...postureFrame(550, "sit"), frameWidth: -1 })).toBeNull();
  expect(live.interrupt()).toBe("unclear");
  // The next valid observation starts a fresh 600ms confirmation; it cannot
  // include the otherwise sufficient samples seen before the adapter failure.
  [625, 750, 875, 1000, 1125].forEach(time => {
    expect(live.accept(postureFrame(time, "sit"))).toBe("waiting");
  });
  expect(live.accept(postureFrame(1250, "sit"))).toBe("holding");
  expect(live.interrupt()).toBe("unclear");
  expect(live.accept(postureFrame(1375, "sit"))).toBe("waiting");
});

test("an invalid live sample clears Combo dwell while preserving already completed cues", () => {
  const live = createSoloComboLiveTracker(["sit", "down", "stand"]);
  [0, 125, 250, 375, 500].forEach(time => live.push(postureFrame(time, "sit")));
  expect(live.getSnapshot().completedTricks).toBe(1);
  [625, 750, 875].forEach(time => live.push(postureFrame(time, "down")));
  expect(live.interrupt()).toMatchObject({ completedTricks: 1, status: "reacquiring", interrupted: true });
  [1000, 1125, 1250, 1375].forEach(time => {
    expect(live.push(postureFrame(time, "down")).completedTricks).toBe(1);
  });
  expect(live.push(postureFrame(1500, "down"))).toMatchObject({ completedTricks: 2, interrupted: true });
  [1625, 1750, 1875, 2000, 2125].forEach(time => live.push(postureFrame(time, "stand")));
  expect(live.getSnapshot()).toMatchObject({ completedTricks: 3, status: "complete", interrupted: true });
});

test("the Spot game opts into shared spatial evidence without requiring a posture classification", () => {
  const postureSpy = jest.spyOn(posture, "classifyDogPosture");
  const spatialSpy = jest.spyOn(spatial, "getDogSpatialObservation");
  const raw: AppleVisionPoseAnalysis = { ...rawAnalysis(),
    frames: Array.from({ length: 9 }, (_, i) => postureFrame(i * 125, "sit")) };
  const input = { config: { gameId: "spot-sprint" as const,
    targetPolygon: [{ x: .1, y: .1 }, { x: .9, y: .1 }, { x: .9, y: .9 }, { x: .1, y: .9 }],
    targetFrameSize: { width: 1000, height: 1000 } }, cueVideoMs: 0, endVideoMs: 1000 };
  const result = verifySoloGame({ ...input, analysis: raw });
  expect(result).toMatchObject({ status: "verified", metric: "zone_hold", scoreMs: 1000 });
  expect(spatialSpy).toHaveBeenCalled();
  expect(postureSpy).not.toHaveBeenCalled();
  expect(verifySoloGame({ ...input, analysis: normalizeDogPoseAnalysis(raw)! })).toEqual(result);
});

test("the actual game verifiers reject a canonical schema with an unapproved provider", () => {
  const canonical = normalizeDogPoseAnalysis({ ...rawAnalysis(),
    frames: Array.from({ length: 9 }, (_, i) => postureFrame(i * 125, "sit")) })!;
  for (const patch of [{ source: "unreviewed-provider" }, { sourceVersion: 2 }, { schema: "unknown-schema" },
    { experimental: true }, { preprocessingVersion: "dog-detector-crop-v1" }]) {
    const unsupported = { ...canonical, ...patch } as unknown as typeof canonical;
    expect(verifyLongestHold({ stance: "sit", cueVideoMs: 0, endVideoMs: 1000, capped: true, analysis: unsupported }))
      .toMatchObject({ status: "unclear", reasonCode: "invalid_analysis" });
    for (const gameId of ["trick-combo", "spot-sprint", "red-light-green-light"] as const) {
      expect(verifySoloGame({ config: { gameId, tricks: ["sit", "down", "stand"],
        targetPolygon: [{ x: .1, y: .1 }, { x: .9, y: .1 }, { x: .9, y: .9 }, { x: .1, y: .9 }],
        targetFrameSize: { width: 1000, height: 1000 } }, cueVideoMs: 0, endVideoMs: 1000, analysis: unsupported }))
        .toMatchObject({ status: "unclear", reasonCode: "invalid_analysis" });
    }
  }
});

test("Red/Green uses shared spatial and motion evidence across an observed stop and finish", () => {
  const postureSpy = jest.spyOn(posture, "classifyDogPosture");
  const spatialSpy = jest.spyOn(spatial, "getDogSpatialObservation");
  const motionSpy = jest.spyOn(spatial, "hasDogMoved");
  const raw: AppleVisionPoseAnalysis = { ...rawAnalysis(), durationMs: 7500,
    frames: Array.from({ length: 61 }, (_, i) => {
      const timestampMs = i * 125, dx = Math.min(.6, Math.max(0, timestampMs - 5500) / 1500 * .6);
      const points = { neck: [.1 + dx, .3], tailBottom: [.2 + dx, .4],
        leftFrontPaw: [.1 + dx, .8], rightFrontPaw: [.1 + dx, .8],
        leftBackPaw: [.2 + dx, .8], rightBackPaw: [.2 + dx, .8] };
      return { timestampMs, state: "pose", animalCount: 1, frameWidth: 1000, frameHeight: 1000,
        keypoints: Object.fromEntries(Object.entries(points).map(([name, [x, y]]) => [name, { x, y, confidence: .95 }])) };
    }) };
  const input = { config: { gameId: "red-light-green-light" as const,
    targetPolygon: [{ x: .65, y: .2 }, { x: .95, y: .2 }, { x: .95, y: .9 }, { x: .65, y: .9 }],
    targetFrameSize: { width: 1000, height: 1000 } }, cueVideoMs: 0, endVideoMs: 7500 };
  const result = verifySoloGame({ ...input, analysis: raw });
  expect(result).toMatchObject({ status: "verified", reasonCode: "green_finish", evidence: { completedRedStops: 1 } });
  expect(spatialSpy).toHaveBeenCalled();
  expect(motionSpy).toHaveBeenCalled();
  expect(postureSpy).not.toHaveBeenCalled();
  expect(verifySoloGame({ ...input, analysis: normalizeDogPoseAnalysis(raw)! })).toEqual(result);
});
jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn() } }));


test("the shared posture upgrade preserves old Hold records without comparing them to a new personal best", async () => {
  const values = new Map<string, string>();
  const storage = { getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); } };
  const store = createLongestHoldRecordsStore(storage), scope = { userId: "user", dogId: "dog" };
  const raw: AppleVisionPoseAnalysis = { ...rawAnalysis(), durationMs: 2000,
    frames: Array.from({ length: 17 }, (_, i) => i <= 8 ? postureFrame(i * 125, "sit") :
      { ...postureFrame(i * 125, "sit"), state: "unknown", keypoints: {} }) };
  const result = verifyLongestHold({ stance: "sit", cueVideoMs: 0, endVideoMs: 2000, capped: true, analysis: raw });
  expect(result).toMatchObject({ status: "verified", reasonCode: "visibility_lost", heldMs: 1000 });
  await store.save(scope, { recordingId: "older-run", result });
  const key = [...values.keys()][0], persisted = JSON.parse(values.get(key)!);
  persisted.records[0].rulesVersion = "longest-hold-side-view-v3";
  values.set(key, JSON.stringify(persisted));
  const before = await store.load(scope);
  expect(before.records[0]).toMatchObject({ recordingId: "older-run", rulesVersion: "longest-hold-side-view-v3",
    heldMs: 1000, reasonCode: "visibility_lost" });
  expect(before.personalBests.sit).toBeNull();
  const after = await store.save(scope, { recordingId: "new-run", result });
  expect(after.records).toHaveLength(2);
  expect(after.personalBests.sit?.recordingId).toBe("new-run");
  expect((await store.load(scope)).records.find(record => record.recordingId === "older-run")?.rulesVersion)
    .toBe("longest-hold-side-view-v3");
});

test("the shared posture upgrade retains previously saved Solo v2 evidence", async () => {
  const values = new Map<string, string>();
  const storage = { getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); } };
  const store = createSoloGameRecordsStore(storage), scope = { userId: "user", dogId: "dog" };
  const raw: AppleVisionPoseAnalysis = { ...rawAnalysis(), durationMs: 2250,
    frames: Array.from({ length: 19 }, (_, i) => postureFrame(i * 125, i < 6 ? "sit" : i < 12 ? "down" : "stand")) };
  const result = verifySoloGame({ config: { gameId: "trick-combo", tricks: ["sit", "down", "stand"] },
    cueVideoMs: 0, endVideoMs: 2250, analysis: raw });
  expect(result.status).toBe("verified");
  await store.save(scope, { recordingId: "older-run", result });
  const key = [...values.keys()][0], persisted = JSON.parse(values.get(key)!);
  persisted.records[0].rulesVersion = "solo-evidence-v2";
  values.set(key, JSON.stringify(persisted));
  expect((await store.load(scope)).records[0]).toMatchObject({ recordingId: "older-run", rulesVersion: "solo-evidence-v2" });
  const saved = await store.save(scope, { recordingId: "new-run", result });
  expect(saved.records).toHaveLength(2);
  expect(saved.records.find(record => record.recordingId === "older-run")?.rulesVersion).toBe("solo-evidence-v2");
});
