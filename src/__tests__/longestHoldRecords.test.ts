jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() } }));
import { createLongestHoldRecordsStore, LongestHoldSaveCancelledError } from "../features/game/flow/longestHoldRecords";
import { LONGEST_HOLD_RULES_VERSION, verifyLongestHold, type LongestHoldStance } from "../features/game/flow/longestHoldVerification";

const scope = { userId: "user-one", dogId: "dog-one" };
const recordedAt = "2026-11-10T12:00:00.000Z";
function checked(stance: LongestHoldStance = "sit", durationMs = 2000, manualEnd = false, unknownFromMs?: number) {
  const coordinates = stance === "sit"
    ? { neck: [0.4, 0.25], tailBottom: [0.65, 0.65], FrontElbow: [0.4, 0.42], FrontKnee: [0.4, 0.62], FrontPaw: [0.4, 0.8], BackElbow: [0.61, 0.65], BackKnee: [0.68, 0.7], BackPaw: [0.7, 0.8] }
    : { neck: [0.4, 0.67], tailBottom: [0.7, 0.73], FrontElbow: [0.42, 0.76], FrontKnee: [0.39, 0.78], FrontPaw: [0.36, 0.8], BackElbow: [0.68, 0.75], BackKnee: [0.72, 0.78], BackPaw: [0.76, 0.8] };
  const keypoints: Record<string, { x: number; y: number; confidence: number }> = {};
  Object.entries(coordinates).forEach(([name, [x, y]]) => {
    const names = name === "neck" || name === "tailBottom" ? [name] : [`left${name}`, `right${name}`];
    names.forEach(joint => { keypoints[joint] = { x, y, confidence: 0.95 }; });
  });
  return verifyLongestHold({ stance, cueVideoMs: 0, endVideoMs: durationMs, capped: !manualEnd, allowTruncatedHold: manualEnd,
    analysis: { version: 1, source: "apple-vision-animal-pose-v1", durationMs, sampleIntervalMs: 125,
      frames: Array.from({ length: durationMs / 125 + 1 }, (_, index) => ({ timestampMs: index * 125,
        state: unknownFromMs !== undefined && index * 125 >= unknownFromMs ? "unknown" : "pose",
        animalCount: 1, frameWidth: 1000, frameHeight: 1000, keypoints })) } });
}
function storage() {
  const items = new Map<string, string>();
  const api = { getItem: jest.fn(async (key: string) => items.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { items.set(key, value); }) };
  return { items, api, store: createLongestHoldRecordsStore(api) };
}

test("saves checked records and keeps separate Sit/Down personal bests", async () => {
  const { store } = storage();
  await store.save(scope, { recordingId: "sit-1", result: checked(), recordedAt });
  await store.save(scope, { recordingId: "sit-2", result: checked("sit", 3000), recordedAt });
  const saved = await store.save(scope, { recordingId: "down-1", result: checked("down"), recordedAt });
  expect(saved.personalBests.sit?.heldMs).toBe(3000);
  expect(saved.personalBests.down?.heldMs).toBe(2000);
  expect(saved.record).toMatchObject({ ...scope, stance: "down", heldMs: 2000, capped: true, method: "On-device posture check", recordedAt });
  expect((await store.load(scope)).records).toHaveLength(3);
});

test("concurrent retries are idempotent and concurrent distinct runs preserve both", async () => {
  const { store, api } = storage(); const result = checked();
  const duplicate = await Promise.all([store.save(scope, { recordingId: "one", result }), store.save(scope, { recordingId: "one", result })]);
  expect(duplicate.map(value => value.alreadySaved)).toEqual([false, true]);
  expect(api.setItem).toHaveBeenCalledTimes(1);
  await Promise.all([store.save(scope, { recordingId: "two", result }), store.save(scope, { recordingId: "three", result: checked("sit", 3000) })]);
  expect((await store.load(scope)).records).toHaveLength(3);
  expect((await store.load(scope)).personalBests.sit?.heldMs).toBe(3000);
});

test("never persists a cloned, manufactured, or unclear result", async () => {
  const { store, api } = storage(); const result = checked();
  await expect(store.save(scope, { recordingId: "copied", result: { ...result } })).rejects.toThrow("completed on-device");
  await expect(store.save(scope, { recordingId: "unclear", result: { ...result, status: "unclear", heldMs: null } })).rejects.toThrow();
  expect(api.setItem).not.toHaveBeenCalled();
});

test("write failure leaves the existing PB intact and permits an honest retry", async () => {
  const { store, api } = storage();
  await store.save(scope, { recordingId: "one", result: checked() });
  api.setItem.mockRejectedValueOnce(new Error("disk full"));
  const next = checked("sit", 3000);
  await expect(store.save(scope, { recordingId: "two", result: next })).rejects.toThrow("disk full");
  expect((await store.load(scope)).personalBests.sit?.heldMs).toBe(2000);
  expect((await store.save(scope, { recordingId: "two", result: next })).personalBests.sit?.heldMs).toBe(3000);
});

test("account and dog scopes do not share records, even with delimiter characters", async () => {
  const { store } = storage();
  await store.save(scope, { recordingId: "one", result: checked() });
  expect((await store.load({ ...scope, userId: "user-two" })).records).toEqual([]);
  expect((await store.load({ ...scope, dogId: "dog-two" })).records).toEqual([]);
  await store.save({ userId: "a:b", dogId: "c" }, { recordingId: "two", result: checked() });
  expect((await store.load({ userId: "a", dogId: "b:c" })).records).toEqual([]);
});

test.each(["invalid JSON", "wrong scope", "wrong source", "wrong score", "unknown version", "wrong completion reason"])("rejects %s without overwriting saved data", async fault => {
  const { store, api, items } = storage();
  await store.save(scope, { recordingId: "one", result: checked() });
  const key = [...items.keys()][0], parsed = JSON.parse(items.get(key)!);
  if (fault === "wrong scope") parsed.scope.dogId = "another-dog";
  if (fault === "wrong source") parsed.records[0].source = "demo";
  if (fault === "wrong score") parsed.records[0].heldMs = 9000;
  if (fault === "unknown version") parsed.version = 2;
  if (fault === "wrong completion reason") parsed.records[0].reasonCode = "posture_break";
  const corrupt = fault === "invalid JSON" ? "{" : JSON.stringify(parsed); items.set(key, corrupt);
  await expect(store.load(scope)).rejects.toThrow();
  await expect(store.save(scope, { recordingId: "two", result: checked() })).rejects.toThrow();
  expect(items.get(key)).toBe(corrupt);
  expect(api.setItem).toHaveBeenCalledTimes(1);
});

test("a duplicate recording with a different verified score is not overwritten", async () => {
  const { store } = storage();
  await store.save(scope, { recordingId: "one", result: checked() });
  await expect(store.save(scope, { recordingId: "one", result: checked("sit", 3000) })).rejects.toThrow("different checked result");
  expect((await store.load(scope)).records).toHaveLength(1);
});

test("checks active ownership again after an awaited read and before writing", async () => {
  const { store, api } = storage(); let active = true;
  api.getItem.mockImplementationOnce(async () => { active = false; return null; });
  await expect(store.save(scope, { recordingId: "one", result: checked() }, { shouldSave: () => active }))
    .rejects.toBeInstanceOf(LongestHoldSaveCancelledError);
  expect(api.setItem).not.toHaveBeenCalled();
});

test("preserves a manual end as a right-censored observed record, distinct from a capture cap", async () => {
  const { store } = storage();
  await store.save(scope, { recordingId: "manual", result: checked("sit", 2000, true) });
  expect((await store.load(scope)).records[0]).toMatchObject({ reasonCode: "recording_ended", capped: true, heldMs: 2000 });
});

test("round-trips a current visibility-lost minimum without adding the unseen remainder", async () => {
  const { store, api } = storage();
  const result = checked("sit", 2000, false, 1125);
  expect(result).toMatchObject({ status: "verified", reasonCode: "visibility_lost", capped: true,
    startMs: 0, endMs: 1000, heldMs: 1000 });
  await store.save(scope, { recordingId: "visible-prefix", result, recordedAt });
  const fresh = createLongestHoldRecordsStore(api);
  const reloaded = await fresh.load(scope);
  expect(reloaded.records[0]).toMatchObject({ recordingId: "visible-prefix", heldMs: 1000, endMs: 1000,
    capped: true, reasonCode: "visibility_lost", rulesVersion: LONGEST_HOLD_RULES_VERSION });
  expect(reloaded.personalBests.sit?.heldMs).toBe(1000);
  expect((await fresh.save(scope, { recordingId: "visible-prefix", result, recordedAt })).alreadySaved).toBe(true);
  expect(api.setItem).toHaveBeenCalledTimes(1);
});

test("does not reinterpret legacy v1/v2 records with the new visibility-lost completion reason", async () => {
  const { store, items } = storage();
  await store.save(scope, { recordingId: "visible-prefix", result: checked("sit", 2000, false, 1125), recordedAt });
  const key = [...items.keys()][0], saved = items.get(key)!;
  for (const rulesVersion of ["longest-hold-side-view-v1", "longest-hold-side-view-v2"]) {
    const parsed = JSON.parse(saved); parsed.records[0].rulesVersion = rulesVersion;
    const invalid = JSON.stringify(parsed); items.set(key, invalid);
    await expect(store.load(scope)).rejects.toThrow();
    await expect(store.save(scope, { recordingId: "new", result: checked() })).rejects.toThrow();
    expect(items.get(key)).toBe(invalid);
  }
});

test("reads earlier v1 records that predate explicit completion reasons", async () => {
  const { store, items } = storage();
  await store.save(scope, { recordingId: "earlier", result: checked() });
  const key = [...items.keys()][0], parsed = JSON.parse(items.get(key)!);
  parsed.records[0].rulesVersion = "longest-hold-side-view-v1";
  delete parsed.records[0].reasonCode;
  items.set(key, JSON.stringify(parsed));
  expect((await store.load(scope)).records[0]).toMatchObject({ reasonCode: "cap_reached", capped: true });
});

test.each(["longest-hold-side-view-v1", "longest-hold-side-view-v2", "longest-hold-side-view-v3"] as const)("preserves %s records while saving and comparing current-rule records separately", async legacyVersion => {
  const { store, items } = storage();
  await store.save(scope, { recordingId: "legacy", result: checked("sit", 3000) });
  const key = [...items.keys()][0], parsed = JSON.parse(items.get(key)!);
  parsed.records[0].rulesVersion = legacyVersion;
  items.set(key, JSON.stringify(parsed));
  const before = await store.load(scope);
  expect(before.records[0]).toMatchObject({ recordingId: "legacy", heldMs: 3000, rulesVersion: legacyVersion });
  expect(before.personalBests.sit).toBeNull();
  const after = await store.save(scope, { recordingId: "current", result: checked("sit", 2000) });
  expect(after.records).toHaveLength(2);
  expect(after.personalBests.sit).toMatchObject({ recordingId: "current", heldMs: 2000, rulesVersion: LONGEST_HOLD_RULES_VERSION });
  await expect(store.save(scope, { recordingId: "legacy", result: checked("sit", 3000) })).rejects.toThrow("different checked result");
  expect((await store.load(scope)).records.find(value => value.recordingId === "legacy")?.rulesVersion).toBe(legacyVersion);
});

test("does not invent a missing completion reason for v2 or current-rule records", async () => {
  const { store, items } = storage();
  await store.save(scope, { recordingId: "missing-reason", result: checked() });
  const key = [...items.keys()][0], saved = items.get(key)!;
  for (const rulesVersion of ["longest-hold-side-view-v2", LONGEST_HOLD_RULES_VERSION]) {
    const parsed = JSON.parse(saved); parsed.records[0].rulesVersion = rulesVersion; delete parsed.records[0].reasonCode;
    const original = JSON.stringify(parsed); items.set(key, original);
    await expect(store.load(scope)).rejects.toThrow();
    await expect(store.save(scope, { recordingId: "new", result: checked() })).rejects.toThrow();
    expect(items.get(key)).toBe(original);
  }
});

test("does not treat an unknown rule version as a historical record", async () => {
  const { store, items } = storage();
  await store.save(scope, { recordingId: "unknown-rules", result: checked() });
  const key = [...items.keys()][0], parsed = JSON.parse(items.get(key)!);
  parsed.records[0].rulesVersion = "longest-hold-side-view-v999";
  const original = JSON.stringify(parsed); items.set(key, original);
  await expect(store.load(scope)).rejects.toThrow();
  await expect(store.save(scope, { recordingId: "new", result: checked() })).rejects.toThrow();
  expect(items.get(key)).toBe(original);
});
// SYNTHETIC STORAGE CONTRACTS. Legacy side-view pose fixtures only produce
// verifier objects for persistence checks; they provide no camera-accuracy evidence.
