jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() } }));
import { createSoloGameRecordsStore, SoloGameSaveCancelledError } from "../features/game/flow/soloGameRecords";
import { SOLO_GAME_RULES_VERSION, verifySoloGame, type SoloGameConfig } from "../features/game/flow/soloGameVerification";
import type { HoldPoseAnalysis } from "../../modules/paws-pose";

// Synthetic native-shaped inputs exercise storage contracts, not real-video accuracy.
const scope = { userId: "account-one", dogId: "dog-one" };
const recordedAt = "2026-11-11T12:00:00.000Z";
const config: SoloGameConfig = { gameId: "spot-sprint", targetFrameSize: { width: 1000, height: 1000 }, targetPolygon: [
  { x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 },
] };

function checked(durationMs = 1000, changedConfig = config, unknown = false) {
  const joints = { neck: [0.4, 0.25], tailBottom: [0.65, 0.65], leftFrontPaw: [0.4, 0.8], rightFrontPaw: [0.42, 0.8],
    leftBackPaw: [0.7, 0.8], rightBackPaw: [0.72, 0.8] };
  const keypoints = Object.fromEntries(Object.entries(joints).map(([name, [x, y]]) => [name, { x, y, confidence: 0.95 }]));
  const analysis: HoldPoseAnalysis = { version: 1, source: "apple-vision-animal-pose-v1", durationMs, sampleIntervalMs: 125,
    frames: Array.from({ length: durationMs / 125 + 1 }, (_, index) => ({ timestampMs: index * 125,
      frameWidth: 1000, frameHeight: 1000, animalCount: 1, state: unknown ? "unknown" : "pose", keypoints })) };
  const result = verifySoloGame({ config: changedConfig, cueVideoMs: 0, endVideoMs: durationMs, analysis });
  if (!unknown) expect(result.status).toBe("verified");
  return result;
}

function storage() {
  const values = new Map<string, string>();
  const adapter = { getItem: jest.fn(async (key: string) => values.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { values.set(key, value); }) };
  return { values, adapter, store: createSoloGameRecordsStore(adapter) };
}

test("persists the original verified interval/config and reloads with a new store instance", async () => {
  const { store, adapter } = storage();
  const saved = await store.save(scope, { recordingId: "round-one", result: checked(), recordedAt });
  expect(saved).toMatchObject({ alreadySaved: false, record: { ...scope, recordingId: "round-one", gameId: "spot-sprint",
    metric: "zone_hold", scoreMs: 1000, startMs: 0, endMs: 1000, capped: true, reasonCode: "zone_observed",
    method: "On-device game check", source: "apple-vision-animal-pose-v1", nativeVersion: 1, config, recordedAt } });
  expect(Object.isFrozen(saved.record.config.targetPolygon?.[0])).toBe(true);
  const reloaded = await createSoloGameRecordsStore(adapter).load(scope);
  expect(reloaded.records).toEqual(saved.records);
  expect(reloaded).not.toHaveProperty("personalBests");
});

test("persists completed Combo and RGL results with their own metric and uncapped interval", async () => {
  const makeFrame = (timestampMs: number, coordinates: Record<string, number[]>) => ({ timestampMs,
    state: "pose" as const, animalCount: 1, frameWidth: 1000, frameHeight: 1000,
    keypoints: Object.fromEntries(Object.entries(coordinates).flatMap(([name, [x, y]]) =>
      (name === "neck" || name === "tailBottom" ? [name] : [`left${name}`, `right${name}`])
        .map(joint => [joint, { x, y, confidence: 0.95 }]))),
  });
  const sit = { neck: [0.4, 0.25], tailBottom: [0.65, 0.65], FrontElbow: [0.4, 0.42], FrontKnee: [0.4, 0.62], FrontPaw: [0.4, 0.8], BackElbow: [0.61, 0.65], BackKnee: [0.68, 0.7], BackPaw: [0.7, 0.8] };
  const down = { neck: [0.4, 0.67], tailBottom: [0.7, 0.73], FrontElbow: [0.42, 0.76], FrontKnee: [0.39, 0.78], FrontPaw: [0.36, 0.8], BackElbow: [0.68, 0.75], BackKnee: [0.72, 0.78], BackPaw: [0.76, 0.8] };
  const stand = { neck: [0.4, 0.3], tailBottom: [0.7, 0.31], FrontElbow: [0.4, 0.47], FrontKnee: [0.4, 0.64], FrontPaw: [0.4, 0.8], BackElbow: [0.7, 0.48], BackKnee: [0.7, 0.64], BackPaw: [0.7, 0.8] };
  const comboFrames = Array.from({ length: 25 }, (_, index) => makeFrame(index * 125, index < 8 ? sit : index < 16 ? down : stand));
  const finishFrames = Array.from({ length: 61 }, (_, index) => {
    // Stay outside throughout the first red, then finish on the next green.
    const dx = Math.min(0.6, Math.max(0, index - 40) * 0.05);
    return makeFrame(index * 125, { neck: [0.1 + dx, 0.3], tailBottom: [0.2 + dx, 0.4], FrontPaw: [0.1 + dx, 0.8], BackPaw: [0.2 + dx, 0.8] });
  });
  const configs: SoloGameConfig[] = [{ gameId: "trick-combo", tricks: ["sit", "down", "stand"] },
    { gameId: "red-light-green-light", targetFrameSize: { width: 1000, height: 1000 }, targetPolygon: [
      { x: 0.65, y: 0.2 }, { x: 0.95, y: 0.2 }, { x: 0.95, y: 0.9 }, { x: 0.65, y: 0.9 },
    ] }];
  const { store } = storage();
  for (const [index, frames] of [comboFrames, finishFrames].entries()) {
    const durationMs = frames[frames.length - 1].timestampMs;
    const result = verifySoloGame({ config: configs[index], cueVideoMs: 0, endVideoMs: durationMs,
      analysis: { version: 1, source: "apple-vision-animal-pose-v1", durationMs, sampleIntervalMs: 125, frames } });
    expect(result.status).toBe("verified");
    const saved = await store.save(scope, { recordingId: `game-${index}`, result, recordedAt });
    expect(saved.record).toMatchObject({ gameId: configs[index].gameId, config: configs[index],
      metric: index === 0 ? "combo_time" : "finish_time", capped: false, scoreMs: result.scoreMs,
      reasonCode: index === 0 ? "combo_completed" : "green_finish" });
  }
  expect((await store.load(scope)).records).toHaveLength(2);
});

test("serializes duplicate retries and distinct concurrent rounds without losing records", async () => {
  const { store, adapter } = storage(); const result = checked();
  const duplicate = await Promise.all([store.save(scope, { recordingId: "one", result }), store.save(scope, { recordingId: "one", result })]);
  expect(duplicate.map(value => value.alreadySaved)).toEqual([false, true]);
  expect(adapter.setItem).toHaveBeenCalledTimes(1);
  await Promise.all([store.save(scope, { recordingId: "two", result }), store.save(scope, { recordingId: "three", result: checked(1500) })]);
  expect((await store.load(scope)).records).toHaveLength(3);
});

test("rejects cloned/modified and genuinely unclear results without storage writes", async () => {
  const { store, adapter } = storage(); const result = checked();
  await expect(store.save(scope, { recordingId: "clone", result: { ...result } })).rejects.toThrow("completed on-device");
  await expect(store.save(scope, { recordingId: "invented", result: { ...result, scoreMs: 99000 } })).rejects.toThrow();
  await expect(store.save(scope, { recordingId: "unknown", result: checked(1000, config, true) })).rejects.toThrow();
  expect(adapter.setItem).not.toHaveBeenCalled();
  expect((await store.load(scope)).records).toEqual([]);
});

test("a failed write preserves previous records and allows an honest retry", async () => {
  const { store, adapter } = storage();
  await store.save(scope, { recordingId: "one", result: checked(), recordedAt });
  adapter.setItem.mockRejectedValueOnce(new Error("disk full"));
  const result = checked(1500);
  await expect(store.save(scope, { recordingId: "two", result, recordedAt })).rejects.toThrow("disk full");
  expect((await store.load(scope)).records.map(value => value.recordingId)).toEqual(["one"]);
  expect((await store.save(scope, { recordingId: "two", result, recordedAt })).records).toHaveLength(2);
});

test("separates accounts and dogs including delimiter characters", async () => {
  const { store } = storage();
  await store.save(scope, { recordingId: "one", result: checked() });
  expect((await store.load({ ...scope, userId: "another-account" })).records).toEqual([]);
  expect((await store.load({ ...scope, dogId: "another-dog" })).records).toEqual([]);
  await store.save({ userId: "a:b", dogId: "c" }, { recordingId: "two", result: checked() });
  expect((await store.load({ userId: "a", dogId: "b:c" })).records).toEqual([]);
});

test("rejects a changed score or target for an existing recording id", async () => {
  const { store } = storage();
  await store.save(scope, { recordingId: "one", result: checked() });
  await expect(store.save(scope, { recordingId: "one", result: checked(1500) })).rejects.toThrow("different checked result");
  const adjusted = { ...config, targetPolygon: config.targetPolygon!.map(point => ({ ...point, x: point.x === 0.1 ? 0.05 : point.x })) };
  await expect(store.save(scope, { recordingId: "one", result: checked(1000, adjusted) })).rejects.toThrow("different checked result");
  expect((await store.load(scope)).records).toHaveLength(1);
});

test("rechecks ownership after an awaited storage read before any write", async () => {
  const { store, adapter } = storage(); let active = true;
  adapter.getItem.mockImplementationOnce(async () => { active = false; return null; });
  await expect(store.save(scope, { recordingId: "one", result: checked() }, { shouldSave: () => active }))
    .rejects.toBeInstanceOf(SoloGameSaveCancelledError);
  expect(adapter.setItem).not.toHaveBeenCalled();
});

test("preserves v1 records beside current rules without relabelling or overwriting the same recording", async () => {
  const { store, adapter, values } = storage();
  await store.save(scope, { recordingId: "legacy", result: checked(), recordedAt });
  const key = [...values.keys()][0], parsed = JSON.parse(values.get(key)!);
  parsed.records[0].rulesVersion = "solo-evidence-v1";
  const original = JSON.stringify(parsed); values.set(key, original);
  const before = await createSoloGameRecordsStore(adapter).load(scope);
  expect(before.records[0]).toMatchObject({ recordingId: "legacy", rulesVersion: "solo-evidence-v1", scoreMs: 1000 });
  expect(values.get(key)).toBe(original);
  await expect(store.save(scope, { recordingId: "legacy", result: checked(), recordedAt })).rejects.toThrow("different checked result");
  expect(values.get(key)).toBe(original);
  const saved = await store.save(scope, { recordingId: "current", result: checked(1500), recordedAt });
  expect(saved.records).toHaveLength(2);
  expect(saved.records.find(value => value.recordingId === "legacy")?.rulesVersion).toBe("solo-evidence-v1");
  expect(saved.records.find(value => value.recordingId === "current")?.rulesVersion).toBe(SOLO_GAME_RULES_VERSION);
  expect(saved).not.toHaveProperty("personalBests");
});

test.each(["json", "scope", "score", "metric", "source", "rules", "config", "reason", "capped", "duplicate"])(
  "rejects damaged %s data without overwriting it", async fault => {
    const { store, adapter, values } = storage();
    await store.save(scope, { recordingId: "one", result: checked(), recordedAt });
    const key = [...values.keys()][0], data = JSON.parse(values.get(key)!);
    if (fault === "scope") data.scope.userId = "another-account";
    if (fault === "score") data.records[0].scoreMs = 12345;
    if (fault === "metric") data.records[0].metric = "combo_time";
    if (fault === "source") data.records[0].source = "demo";
    if (fault === "rules") data.records[0].rulesVersion = "unknown";
    if (fault === "config") data.records[0].config.targetPolygon = [];
    if (fault === "reason") data.records[0].reasonCode = "combo_completed";
    if (fault === "capped") data.records[0].capped = false;
    if (fault === "duplicate") data.records.push(data.records[0]);
    const damaged = fault === "json" ? "{" : JSON.stringify(data); values.set(key, damaged);
    await expect(store.load(scope)).rejects.toThrow();
    await expect(store.save(scope, { recordingId: "two", result: checked() })).rejects.toThrow();
    expect(values.get(key)).toBe(damaged);
    expect(adapter.setItem).toHaveBeenCalledTimes(1);
  });
// SYNTHETIC STORAGE CONTRACTS. Legacy side-view pose fixtures only produce
// verifier objects for persistence checks; they provide no camera-accuracy evidence.
