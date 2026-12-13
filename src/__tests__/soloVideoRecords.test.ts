jest.mock("@react-native-async-storage/async-storage", () => ({ __esModule: true, default: { getItem: jest.fn(), setItem: jest.fn() } }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: null, documentDirectory: null }));
import { createSoloPlayRecordsStore } from "../features/game/flow/soloPlayRecords";
import { acceptSoloVideoResponse } from "../features/dog-perception/videoReceipt";
import { videoContext, videoOwner, videoRecording, videoResponse } from "./fixtures/soloVideo";

function harness() {
  const values = new Map<string, string>();
  const storage = { getItem: jest.fn(async (k: string) => values.get(k) ?? null), setItem: jest.fn(async (k: string, v: string) => { values.set(k, v); }) };
  const files = { cacheDirectory: "file:///app/cache/", documentDirectory: "file:///app/docs/",
    getInfoAsync: jest.fn(async (uri: string) => ({ exists: !uri.includes("play-"), isDirectory: false, size: 2000 })),
    makeDirectoryAsync: jest.fn(async () => {}), copyAsync: jest.fn(async () => {}), deleteAsync: jest.fn(async () => {}) };
  files.copyAsync.mockImplementation(async () => { files.getInfoAsync.mockResolvedValue({ exists: true, isDirectory: false, size: 2000 }); });
  return { values, storage, files, store: createSoloPlayRecordsStore(storage, files) };
}
const receipt = (uncertain = false) => acceptSoloVideoResponse(videoResponse(videoContext(), uncertain), { userId: videoOwner.userId, context: videoContext() });

test.each([false, true])("persists and reopens the authentic receipt and video; uncertain=%s", async uncertain => {
  const h = harness(), checked = receipt(uncertain);
  const saved = await h.store.save(videoRecording(), videoOwner, 23500, () => true, checked);
  expect(saved.verificationStatus).toBe(uncertain ? "unclear" : "verified");
  expect(saved.scoreMs).toBe(uncertain ? null : checked.assessment.scoreMs);
  expect(saved.verification?.videoSha256).toBe("a".repeat(64));
  const reopened = createSoloPlayRecordsStore(h.storage, h.files);
  expect(await reopened.get(videoOwner, saved.id)).toEqual(saved);
  expect(await reopened.save(videoRecording(), videoOwner, 23500, () => true, checked)).toEqual(saved);
  expect(h.files.copyAsync).toHaveBeenCalledTimes(1);
});

test("a clone or recording-mismatched result cannot create a verified record", async () => {
  const h = harness(), checked = receipt();
  await expect(h.store.save(videoRecording(), videoOwner, 23500, undefined, { ...checked })).rejects.toThrow("authenticated");
  await expect(h.store.save(videoRecording("different-recording"), videoOwner, 23500, undefined, checked)).rejects.toThrow("authenticated");
  expect(h.files.copyAsync).not.toHaveBeenCalled(); expect(h.storage.setItem).not.toHaveBeenCalled();
});

test("a local write failure can retry the same receipt without losing the original video", async () => {
  const h = harness(), checked = receipt();
  h.storage.setItem.mockRejectedValueOnce(new Error("disk full"));
  await expect(h.store.save(videoRecording(), videoOwner, 23500, () => true, checked)).rejects.toThrow("disk full");
  expect(h.files.deleteAsync).toHaveBeenCalledTimes(1);
  expect(h.files.deleteAsync).not.toHaveBeenCalledWith(videoRecording().uri, expect.anything());
  h.files.getInfoAsync.mockImplementation(async uri => ({ exists: !uri.includes("play-"), isDirectory: false, size: 2000 }));
  expect((await h.store.save(videoRecording(), videoOwner, 23500, () => true, checked)).verificationStatus).toBe("verified");
});

test("tampered stored score is rejected rather than silently promoted", async () => {
  const h = harness(); await h.store.save(videoRecording(), videoOwner, 23500, undefined, receipt());
  const [key, raw] = [...h.values.entries()][0]; const value = JSON.parse(raw);
  value.records[0].record.scoreMs += 1000; h.values.set(key, JSON.stringify(value));
  await expect(h.store.list(videoOwner)).rejects.toThrow("invalid");
});
