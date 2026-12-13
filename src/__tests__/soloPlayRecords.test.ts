jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() } }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: null, documentDirectory: null }));
import { createSoloPlayRecordsStore, SoloPlaySaveCancelledError, type SoloPlayFiles } from "../features/game/flow/soloPlayRecords";
import type { SoloRecording } from "../features/game/flow/soloRecording";
import type { SoloGameConfig } from "../features/game/flow/soloGameVerification";

// In-memory file and metadata adapters test storage behavior, not a device filesystem or AI.
const owner = { userId: "user-one", dogId: "dog-one" };
const recordedAt = "2026-11-13T12:00:00.000Z";
const polygon = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }];
const configurations: ("sit" | "down" | SoloGameConfig)[] = ["sit", "down",
  { gameId: "trick-combo", tricks: ["sit", "down", "stand"] },
  { gameId: "spot-sprint", targetPolygon: polygon, targetFrameSize: { width: 1920, height: 1080 } },
  { gameId: "red-light-green-light", targetPolygon: polygon, targetFrameSize: { width: 1920, height: 1080 } }];
function recording(config: typeof configurations[number] = "sit", id = "round-one", profile = owner): SoloRecording {
  const timing = { ...profile, recordedAt, elapsedSeconds: 20, capped: true, cueVideoMs: 3000, cueUncertaintyMs: 350,
    captureSource: "expo-camera-paws-v1" as const };
  return { id, uri: `file:///app/cache/Camera/${id}.mov`, gameId: typeof config === "string" ? "longest-sit" : config.gameId,
    durationSeconds: 20, target: "mat", ...(typeof config === "string" ? { hold: { ...timing, stance: config } } : { solo: { ...timing, config } }) };
}
function harness() {
  const values = new Map<string, string>(), videos = new Map<string, number>();
  const storage = { getItem: jest.fn(async (key: string) => values.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { values.set(key, value); }) };
  const files = { cacheDirectory: "file:///app/cache/", documentDirectory: "file:///app/documents/",
    getInfoAsync: jest.fn(async (uri: string) => videos.has(uri) ? { exists: true, isDirectory: false, size: videos.get(uri)! } : { exists: false }),
    makeDirectoryAsync: jest.fn(async (_uri: string, _options: { intermediates: boolean }) => {}),
    copyAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => { if (!videos.has(from)) throw new Error("source missing"); videos.set(to, videos.get(from)!); }),
    deleteAsync: jest.fn(async (uri: string, _options: { idempotent: boolean }) => { videos.delete(uri); }) };
  const add = (input = recording()) => { videos.set(input.uri, 4096); return input; };
  return { values, videos, storage, files, add, store: createSoloPlayRecordsStore(storage, files) };
}

test.each(configurations)("saves a full unjudged round with configuration %j and reopens its document copy", async config => {
  const h = harness(), input = h.add(recording(config));
  const saved = await h.store.save(input, owner, 23500);
  expect(saved).toMatchObject({ id: input.id, gameId: input.gameId, ...owner, recordedAt, videoDurationMs: 23500,
    roundDurationMs: 20000, verificationStatus: "unverified", scoreMs: null, localOnly: true, cueVideoMs: 3000, cueUncertaintyMs: 350,
    configuration: typeof config === "string" ? { gameId: "longest-sit", stance: config } : config });
  expect(saved.videoUri).toMatch(/^file:\/\/\/app\/documents\/solo-play-records\/play-[a-z0-9-]+\.mov$/);
  expect(h.files.copyAsync).toHaveBeenCalledWith({ from: input.uri, to: saved.videoUri });
  expect(h.videos.get(saved.videoUri)).toBe(4096);
  expect(h.videos.has(input.uri)).toBe(true);
  expect(Object.isFrozen(saved.configuration)).toBe(true);
  expect(Object.isFrozen(saved)).toBe(true);
  h.videos.delete(input.uri); // The review screen may now clean up its temporary original.
  const reopened = createSoloPlayRecordsStore(h.storage, h.files);
  expect(await reopened.get(owner, input.id)).toEqual(saved);
  expect(await reopened.list(owner, input.gameId as any)).toEqual([saved]);
  expect(await reopened.save(input, owner, 23500)).toEqual(saved);
  expect(h.files.copyAsync).toHaveBeenCalledTimes(1);
  expect(h.storage.setItem).toHaveBeenCalledTimes(1);
  expect([...h.values.keys()][0]).toContain("paws:solo-play:v1:");
});

test("snapshots settings and ownership before awaiting, including ordered tricks and target coordinates", async () => {
  const h = harness(), config = { gameId: "spot-sprint" as const, targetPolygon: polygon.map(p => ({ ...p })), targetFrameSize: { width: 1920, height: 1080 } };
  const input = h.add(recording(config)); const profile = { ...owner };
  const pending = h.store.save(input, profile, 23500);
  config.targetPolygon[0].x = 0.4; config.targetFrameSize.width = 1;
  input.hold = { ...recording().hold! }; input.solo!.cueVideoMs = 100; profile.dogId = "changed";
  const saved = await pending;
  expect(saved.dogId).toBe(owner.dogId);
  expect(saved.cueVideoMs).toBe(3000);
  expect(saved.configuration).toMatchObject({ targetPolygon: [{ x: 0.1, y: 0.1 }, ...polygon.slice(1)], targetFrameSize: { width: 1920, height: 1080 } });
  expect(Object.isFrozen((saved.configuration as SoloGameConfig).targetPolygon?.[0])).toBe(true);
});

test("serializes duplicate and distinct concurrent saves across store instances", async () => {
  const h = harness(), first = h.add(), second = h.add(recording("down", "round-two"));
  const otherStore = createSoloPlayRecordsStore(h.storage, h.files);
  const saved = await Promise.all([h.store.save(first, owner, 23500), otherStore.save(first, owner, 23500), h.store.save(second, owner, 23500)]);
  expect(saved[0]).toEqual(saved[1]);
  expect(h.files.copyAsync).toHaveBeenCalledTimes(2);
  expect((await h.store.list(owner)).map(r => r.id).sort()).toEqual(["round-one", "round-two"]);
});

test("separates owners and games, including delimiter characters, and sorts newest first", async () => {
  const h = harness(), older = h.add(), newer = h.add(recording(configurations[2], "newer"));
  newer.solo!.recordedAt = "2026-11-13T13:00:00.000Z";
  await h.store.save(older, owner, 23500); await h.store.save(newer, owner, 23500);
  expect((await h.store.list(owner)).map(r => r.id)).toEqual(["newer", "round-one"]);
  expect((await h.store.list(owner, "longest-sit")).map(r => r.id)).toEqual(["round-one"]);
  expect(await h.store.get({ ...owner, dogId: "other" }, older.id)).toBeNull();
  expect(await h.store.list({ ...owner, userId: "other" })).toEqual([]);
  const special = { userId: "a:b", dogId: "c" };
  await h.store.save(h.add(recording("sit", "special", special)), special, 23500);
  expect(await h.store.list({ userId: "a", dogId: "b:c" })).toEqual([]);
});

test.each([
  ["manual stop", (v: SoloRecording) => { v.hold!.capped = false; }],
  ["short metadata", (v: SoloRecording) => { v.hold!.elapsedSeconds = 19.999; }],
  ["old 30-second round", (v: SoloRecording) => { v.hold!.elapsedSeconds = 30; }],
  ["mismatched duration", (v: SoloRecording) => { v.durationSeconds = 19; }],
  ["negative cue", (v: SoloRecording) => { v.hold!.cueVideoMs = -1; }],
  ["unreliable cue", (v: SoloRecording) => { v.hold!.cueUncertaintyMs = 751; }],
  ["other account", (v: SoloRecording) => { v.hold!.userId = "other"; }],
  ["other dog", (v: SoloRecording) => { v.hold!.dogId = "other"; }],
  ["unknown capture source", (v: SoloRecording) => { v.hold!.captureSource = "external" as any; }],
  ["invalid stance", (v: SoloRecording) => { v.hold!.stance = "stand" as any; }],
  ["unsupported game", (v: SoloRecording) => { v.gameId = "paws-says" as any; }],
  ["missing metadata", (v: SoloRecording) => { delete v.hold; }],
  ["invalid date", (v: SoloRecording) => { v.hold!.recordedAt = "yesterday"; }],
] as const)("rejects %s before any read, copy, or write", async (_name, mutate) => {
  const h = harness(), input = h.add(); mutate(input);
  await expect(h.store.save(input, owner, 23500)).rejects.toThrow("complete 20-second");
  expect(h.storage.getItem).not.toHaveBeenCalled(); expect(h.files.copyAsync).not.toHaveBeenCalled(); expect(h.storage.setItem).not.toHaveBeenCalled();
});

test.each([22999.99, 20000, NaN, Infinity, -1])("rejects actual movie duration %s that cannot cover the whole round", async duration => {
  const h = harness(); await expect(h.store.save(h.add(), owner, duration)).rejects.toThrow("complete 20-second");
  expect(h.files.copyAsync).not.toHaveBeenCalled();
});

test("rejects missing/invalid settings and game mismatch without inventing configuration", async () => {
  const h = harness(), input = h.add(recording(configurations[2]));
  input.solo!.config = { gameId: "trick-combo", tricks: ["sit", "sit", "stand"] };
  await expect(h.store.save(input, owner, 23500)).rejects.toThrow();
  input.solo!.config = configurations[3] as SoloGameConfig;
  await expect(h.store.save(input, owner, 23500)).rejects.toThrow();
  expect(h.files.copyAsync).not.toHaveBeenCalled();
});

test.each([
  "https://example.test/video.mov", "file:///outside/Camera/video.mov", "file:///app/cache/Camera/../video.mov",
  "file:///app/cache/Camera/%2e%2e/video.mov", "file:///app/cache/Camera/sub%2Fvideo.mov", "file:///app/cache/Camera/sub/video.mov",
  "file:///app/cache/Camera/video.mov?token=test", "file:///app/cache/Camera/video.mov#test", "file://other/app/cache/Camera/video.mov",
  "file:///app/documents/solo-play-records/play-test.mov", "file:///app/cache/Camera/video.txt", "file:///app/cache/Camera/sub%5cvideo.mov",
])("rejects a non-camera or unsafe source %s", async uri => {
  const h = harness(), input = h.add(); input.uri = uri;
  await expect(h.store.save(input, owner, 23500)).rejects.toThrow("app's camera");
  expect(h.files.copyAsync).not.toHaveBeenCalled(); expect(h.files.deleteAsync).not.toHaveBeenCalled();
});

test.each([undefined, 0])("rejects a missing or empty camera file (%s)", async size => {
  const h = harness(), input = recording(); if (size !== undefined) h.videos.set(input.uri, size);
  await expect(h.store.save(input, owner, 23500)).rejects.toThrow("missing or empty");
  expect(h.storage.setItem).not.toHaveBeenCalled(); expect(h.files.copyAsync).not.toHaveBeenCalled();
});

test("rolls back only the copied document video after a failed write and safely retries", async () => {
  const h = harness(), first = h.add(); await h.store.save(first, owner, 23500);
  const prior = [...h.values.values()][0], second = h.add(recording("down", "second"));
  h.storage.setItem.mockRejectedValueOnce(new Error("disk full"));
  await expect(h.store.save(second, owner, 23500)).rejects.toThrow("disk full");
  expect([...h.values.values()][0]).toBe(prior);
  const failedDestination = h.files.copyAsync.mock.calls[1][0].to;
  expect(h.files.deleteAsync).toHaveBeenCalledWith(failedDestination, { idempotent: true });
  expect(h.videos.has(second.uri)).toBe(true); expect(h.videos.has(failedDestination)).toBe(false);
  await h.store.save(second, owner, 23500);
  expect(await h.store.list(owner)).toHaveLength(2);
});

test.each(["throw", "truncated"])("cleans a partial copy (%s), preserves the original and does not persist metadata", async mode => {
  const h = harness(), input = h.add();
  h.files.copyAsync.mockImplementationOnce(async ({ to }) => { h.videos.set(to, 5); if (mode === "throw") throw new Error("copy failed"); });
  await expect(h.store.save(input, owner, 23500)).rejects.toThrow(mode === "throw" ? "copy failed" : "incomplete");
  expect(h.videos).toEqual(new Map([[input.uri, 4096]])); expect(h.storage.setItem).not.toHaveBeenCalled();
});

test("reports rollback failure honestly instead of returning a saved play", async () => {
  const h = harness(); h.storage.setItem.mockRejectedValueOnce(new Error("disk full")); h.files.deleteAsync.mockRejectedValueOnce(new Error("locked"));
  await expect(h.store.save(h.add(), owner, 23500)).rejects.toThrow("could not be removed");
  expect(await h.store.list(owner)).toEqual([]);
});

test.each(["before", "read", "copy", "copied-info"])("blocks changed ownership at %s and removes any uncommitted copy", async stage => {
  const h = harness(), input = h.add(); let active = stage !== "before";
  if (stage === "read") h.storage.getItem.mockImplementationOnce(async () => { active = false; return null; });
  if (stage === "copy") h.files.copyAsync.mockImplementationOnce(async ({ from, to }) => { h.videos.set(to, h.videos.get(from)!); active = false; });
  if (stage === "copied-info") h.files.getInfoAsync.mockImplementation(async uri => {
    if (uri.includes("documents") && h.videos.has(uri)) active = false;
    return h.videos.has(uri) ? { exists: true, isDirectory: false, size: h.videos.get(uri)! } : { exists: false };
  });
  await expect(h.store.save(input, owner, 23500, () => active)).rejects.toBeInstanceOf(SoloPlaySaveCancelledError);
  expect(h.storage.setItem).not.toHaveBeenCalled(); expect(h.videos).toEqual(new Map([[input.uri, 4096]]));
});

test("an already-started successful storage write stays committed when the screen changes", async () => {
  const h = harness(), input = h.add(); let active = true;
  h.storage.setItem.mockImplementationOnce(async (key, value) => { active = false; h.values.set(key, value); });
  const saved = await h.store.save(input, owner, 23500, () => active);
  expect(await h.store.get(owner, input.id)).toEqual(saved); expect(h.videos.has(saved.videoUri)).toBe(true); expect(h.files.deleteAsync).not.toHaveBeenCalled();
});

test.each(["stance", "cue", "source", "duration", "date"])("rejects changed %s on the same recording ID", async change => {
  const h = harness(), input = h.add(); await h.store.save(input, owner, 23500);
  if (change === "stance") input.hold!.stance = "down";
  if (change === "cue") input.hold!.cueUncertaintyMs = 400;
  if (change === "source") input.uri = "file:///app/cache/Camera/other.mov";
  if (change === "date") input.hold!.recordedAt = "2026-11-13T13:00:00.000Z";
  await expect(h.store.save(input, owner, change === "duration" ? 24000 : 23500)).rejects.toThrow("different play details");
  expect(h.files.copyAsync).toHaveBeenCalledTimes(1); expect(h.storage.setItem).toHaveBeenCalledTimes(1);
});

test("does not call a missing persistent video a successful duplicate save", async () => {
  const h = harness(), input = h.add(), saved = await h.store.save(input, owner, 23500); h.videos.delete(saved.videoUri);
  await expect(h.store.save(input, owner, 23500)).rejects.toThrow("no longer available");
  expect(h.storage.setItem).toHaveBeenCalledTimes(1);
});

test.each(["score", "status", "owner", "duration", "path", "duplicate", "invalid-json"])("rejects corrupted persisted %s without overwriting it", async corruption => {
  const h = harness(), input = h.add(); await h.store.save(input, owner, 23500);
  const key = [...h.values.keys()][0], body = JSON.parse(h.values.get(key)!);
  if (corruption === "score") body.records[0].record.scoreMs = 10000;
  if (corruption === "status") body.records[0].record.verificationStatus = "verified";
  if (corruption === "owner") body.records[0].record.dogId = "someone-else";
  if (corruption === "duration") body.records[0].record.videoDurationMs = 21000;
  if (corruption === "path") body.records[0].fileName = "../outside.mov";
  if (corruption === "duplicate") body.records.push(body.records[0]);
  const raw = corruption === "invalid-json" ? "{" : JSON.stringify(body); h.values.set(key, raw);
  await expect(h.store.list(owner)).rejects.toThrow();
  await expect(h.store.save(h.add(recording("down", "new")), owner, 23500)).rejects.toThrow();
  expect(h.values.get(key)).toBe(raw); expect(h.storage.setItem).toHaveBeenCalledTimes(1); expect(h.files.copyAsync).toHaveBeenCalledTimes(1);
});

test("resolves persisted relative filenames against the current app document container", async () => {
  const h = harness(), saved = await h.store.save(h.add(), owner, 23500);
  const relocated = createSoloPlayRecordsStore(h.storage, { ...h.files, documentDirectory: "file:///new-container/documents/" });
  expect((await relocated.get(owner, saved.id))!.videoUri).toBe(saved.videoUri.replace("/app/", "/new-container/"));
  expect([...h.values.values()][0]).not.toContain("file:");
});

test("fails unavailable document storage before copying, while an empty history stays readable", async () => {
  const h = harness(), unavailable = createSoloPlayRecordsStore(h.storage, { ...h.files, documentDirectory: null } as SoloPlayFiles);
  expect(await unavailable.list(owner)).toEqual([]);
  await expect(unavailable.save(h.add(), owner, 23500)).rejects.toThrow("unavailable");
  expect(h.files.copyAsync).not.toHaveBeenCalled();
});
