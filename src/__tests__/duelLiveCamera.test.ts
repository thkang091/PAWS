import { createDuelCameraCapture, DUEL_CAMERA_CAPTURE_TIMEOUT_MS, DUEL_CAMERA_MAX_JPEG_BYTES,
  isDuelCameraCacheImage } from "../features/game/duel/duelLiveCameraTypes";

const image = { jpegBase64: "/9j/" + "A".repeat(64), width: 640, height: 480 };
const pending = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

test("captures only after readiness, with monotonic uncertainty rather than an invented exposure timestamp", async () => {
  let now = 1000;
  const producer = jest.fn(async () => { now += 240; return image; });
  const camera = createDuelCameraCapture(producer, () => now);
  await expect(camera.capture()).rejects.toMatchObject({ code: "not_ready" });
  expect(producer).not.toHaveBeenCalled();
  camera.setReady(true);
  expect(await camera.capture()).toEqual({ ...image, frameSeq: 1, captureStartedMonotonicMs: 1000,
    captureEndedMonotonicMs: 1240, capturedMonotonicMs: 1120, timingUncertaintyMs: 120 });
  expect(jest.getTimerCount()).toBe(0);
});

test("does not overlap captures or exceed one new capture per second", async () => {
  let now = 1000;
  const frame = pending<typeof image>();
  const producer = jest.fn(() => frame.promise);
  const camera = createDuelCameraCapture(producer, () => now);
  camera.setReady(true);
  const first = camera.capture();
  await expect(camera.capture()).rejects.toMatchObject({ code: "busy" });
  frame.resolve(image);
  await first;
  now = 1999;
  await expect(camera.capture()).rejects.toMatchObject({ code: "throttled" });
  now = 2000;
  expect((await camera.capture()).frameSeq).toBe(2);
  expect(producer).toHaveBeenCalledTimes(2);
});

test("cancel rejects immediately but keeps native singleflight until its old result settles", async () => {
  let now = 1000;
  const frame = pending<typeof image>();
  const camera = createDuelCameraCapture(() => frame.promise, () => now);
  camera.setReady(true);
  const request = camera.capture();
  camera.cancel();
  await expect(request).rejects.toMatchObject({ code: "cancelled" });
  now = 3000;
  await expect(camera.capture()).rejects.toMatchObject({ code: "busy" });
  frame.resolve(image);
  await Promise.resolve();
  await Promise.resolve();
  expect((await camera.capture()).frameSeq).toBe(2);
});

test("camera deactivation prevents a late old image from becoming a valid result", async () => {
  const frame = pending<typeof image>();
  const camera = createDuelCameraCapture(() => frame.promise);
  camera.setReady(true);
  const request = camera.capture();
  camera.setReady(false);
  camera.setReady(true);
  frame.resolve(image);
  await expect(request).rejects.toMatchObject({ code: "cancelled" });
});

test("aborted requests never start acquisition and an in-flight signal cancels the wait", async () => {
  const abort = new AbortController();
  const frame = pending<typeof image>();
  const producer = jest.fn(() => frame.promise);
  const camera = createDuelCameraCapture(producer);
  camera.setReady(true);
  abort.abort();
  await expect(camera.capture(abort.signal)).rejects.toMatchObject({ code: "cancelled" });
  expect(producer).not.toHaveBeenCalled();
  const current = new AbortController();
  const request = camera.capture(current.signal);
  current.abort();
  await expect(request).rejects.toMatchObject({ code: "cancelled" });
  frame.resolve(image);
  await Promise.resolve();
  expect(jest.getTimerCount()).toBe(0);
});

test("a missing native result times out without silently opening a second acquisition", async () => {
  const frame = pending<typeof image>();
  const camera = createDuelCameraCapture(() => frame.promise);
  camera.setReady(true);
  const request = camera.capture();
  const rejected = expect(request).rejects.toMatchObject({ code: "timeout" });
  jest.advanceTimersByTime(DUEL_CAMERA_CAPTURE_TIMEOUT_MS);
  await rejected;
  await expect(camera.capture()).rejects.toMatchObject({ code: "busy" });
  frame.resolve(image);
  await Promise.resolve();
  expect(jest.getTimerCount()).toBe(0);
});

test.each([
  { width: 0 }, { height: NaN }, { width: 4000 }, { jpegBase64: "data:image/jpeg;base64," + image.jpegBase64 },
  { jpegBase64: "/9j/" + "A".repeat(DUEL_CAMERA_MAX_JPEG_BYTES * 2) },
])("invalid or excessive image evidence is rejected (case %#)", async change => {
  const camera = createDuelCameraCapture(async () => ({ ...image, ...change }));
  camera.setReady(true);
  await expect(camera.capture()).rejects.toMatchObject({ code: "invalid_frame" });
});

test("cache cleanup is limited to camera-created image files", () => {
  const cache = "file:///app/cache/";
  expect(isDuelCameraCacheImage("file:///app/cache/Camera/photo.jpg", cache)).toBe(true);
  for (const uri of ["file:///app/cache/Camera/video.mov", "file:///app/documents/photo.jpg",
    "file:///app/cache/Camera/nested/photo.jpg", "file:///app/cache/Camera/../secret.jpg",
    "file:///app/cache/Camera/%2E%2E/secret.jpg", "file:///app/cache/Camera/photo.jpg?token=a",
    "https://example.com/app/cache/Camera/photo.jpg", "file:///app/cache/Camera/x%2Fsecret.jpg"]) {
    expect(isDuelCameraCacheImage(uri, cache)).toBe(false);
  }
  expect(isDuelCameraCacheImage("file:///app/cache/Camera/photo.jpg", null)).toBe(false);
});
