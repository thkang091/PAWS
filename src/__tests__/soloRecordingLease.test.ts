jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///app/cache/", deleteAsync: jest.fn(async () => {}) }));
import { deleteAsync } from "expo-file-system/legacy";
import { discardSoloRecording, getSoloRecording, retainSoloRecording, saveSoloRecording, deleteSoloVideo } from "../features/game/flow/soloRecording";
import { videoRecording } from "./fixtures/soloVideo";

const capture = (name: string) => {
  const { id: _id, ...input } = videoRecording(name);
  return saveSoloRecording(input);
};
beforeEach(() => { jest.clearAllMocks(); });

test("review unmount discards lookup but protects uploaded file until lease release", () => {
  const clip = capture("lease-one");
  const release = retainSoloRecording(clip.id);
  discardSoloRecording(clip.id);
  expect(getSoloRecording(clip.id)).toBeNull();
  expect(deleteAsync).not.toHaveBeenCalled();
  release(); release();
  expect(deleteAsync).toHaveBeenCalledTimes(1);
  expect(deleteAsync).toHaveBeenCalledWith(clip.uri, { idempotent: true });
});

test("recording a new round cannot delete the previous round while it is analyzed or copied", () => {
  const previous = capture("lease-previous");
  const release = retainSoloRecording(previous.id);
  const next = capture("lease-next");
  expect(getSoloRecording(next.id)).toEqual(next);
  expect(deleteAsync).not.toHaveBeenCalled();
  release();
  expect(deleteAsync).toHaveBeenCalledWith(previous.uri, { idempotent: true });
  discardSoloRecording(next.id);
});

test("multiple readers and direct deletion requests wait for the last reader", () => {
  const clip = capture("lease-multiple");
  const first = retainSoloRecording(clip.id), second = retainSoloRecording(clip.id);
  discardSoloRecording(clip.id); deleteSoloVideo(clip.uri);
  first();
  expect(deleteAsync).not.toHaveBeenCalled();
  second();
  expect(deleteAsync).toHaveBeenCalledTimes(1);
});

test("releasing a completed analysis while review is still open keeps its active preview", () => {
  const clip = capture("lease-active");
  const release = retainSoloRecording(clip.id);
  release();
  expect(deleteAsync).not.toHaveBeenCalled();
  expect(getSoloRecording(clip.id)).toEqual(clip);
  discardSoloRecording(clip.id);
  expect(deleteAsync).toHaveBeenCalledTimes(1);
});

test("unknown identifiers cannot acquire arbitrary file leases", () => {
  expect(() => retainSoloRecording("file:///app/cache/Camera/other.mov")).toThrow("no longer available");
  expect(deleteAsync).not.toHaveBeenCalled();
});

test("a valid recording identifier cannot lease a substituted camera video", () => {
  const clip = capture("lease-pinned");
  expect(() => retainSoloRecording(clip.id, "file:///app/cache/Camera/substituted.mov")).toThrow("does not match");
  discardSoloRecording(clip.id);
  expect(deleteAsync).toHaveBeenCalledTimes(1);
});
