import { scanSoloTarget } from "../features/game/flow/soloTargetScan";
import type { LegacyTargetScanResult, LiveTargetScanResult, TargetQuad } from "../features/game/flow/soloTargetGeometry";

const corners: TargetQuad = [
  { x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 },
];
const legacyResult: LegacyTargetScanResult = {
  version: 1, source: "apple-vision-rectangles-v1", frameWidth: 720, frameHeight: 1280,
  timestampMs: 100, candidates: [{ corners, confidence: 0.8 }], selectedIndex: 0,
};
const liveResult: LiveTargetScanResult = {
  ...legacyResult, version: 2, source: "apple-vision-live-rectangles-v2",
  requestId: "scan-1", frameId: 15, hostTimeMs: 3000,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test("a selected live result keeps its exact geometry and frame without recording a setup clip", async () => {
  const legacy = jest.fn(async () => legacyResult);
  const result = await scanSoloTarget({ live: async () => liveResult, legacy, isCancelled: () => false });
  expect(result).toBe(liveResult);
  expect(legacy).not.toHaveBeenCalled();
});

test.each([0, null])("without a live capability, the existing video scan can return selectedIndex=%s", async selectedIndex => {
  const result = { ...legacyResult, selectedIndex };
  const legacy = jest.fn(async () => result);
  await expect(scanSoloTarget({ legacy, isCancelled: () => false })).resolves.toBe(result);
  expect(legacy).toHaveBeenCalledTimes(1);
});

test.each([
  ["no detected boundary", { ...liveResult, candidates: [], selectedIndex: null }],
  ["unselected candidates", { ...liveResult, selectedIndex: null }],
  ["wrong result generation", legacyResult],
  ["invalid selected candidate", { ...liveResult, selectedIndex: 1 }],
  ["missing frame ownership", { ...liveResult, frameId: undefined }],
  ["missing response", null],
])("live %s falls back once and returns the original legacy envelope", async (_label, response) => {
  const legacy = jest.fn(async () => legacyResult);
  await expect(scanSoloTarget({ live: async () => response, legacy, isCancelled: () => false })).resolves.toBe(legacyResult);
  expect(legacy).toHaveBeenCalledTimes(1);
  // A separate movie's geometry must keep its legacy identity, not be retagged
  // with the failed live request's frame ID.
  expect(legacyResult).not.toHaveProperty("frameId");
});

test("a native live failure preserves the existing video scan's honest not-found result", async () => {
  const notFound: LegacyTargetScanResult = { ...legacyResult, candidates: [], selectedIndex: null };
  const legacy = jest.fn(async () => notFound);
  await expect(scanSoloTarget({
    live: async () => { throw new Error("Live frame expired"); }, legacy, isCancelled: () => false,
  })).resolves.toBe(notFound);
  expect(legacy).toHaveBeenCalledTimes(1);
});

test.each([true, false])("cancellation before entry starts neither native work nor a recording (live=%s)", async hasLive => {
  const live = jest.fn(async () => liveResult);
  const legacy = jest.fn(async () => legacyResult);
  await expect(scanSoloTarget({ live: hasLive ? live : undefined, legacy, isCancelled: () => true })).rejects.toThrow("Scan cancelled");
  expect(live).not.toHaveBeenCalled();
  expect(legacy).not.toHaveBeenCalled();
});

test.each(["selected", "not-found", "rejected"] as const)(
  "a retired camera's late live %s response cannot start a new fallback recording", async outcome => {
    const native = deferred<unknown>();
    let cancelled = false;
    const live = jest.fn(() => native.promise);
    const legacy = jest.fn(async () => legacyResult);
    const task = scanSoloTarget({ live, legacy, isCancelled: () => cancelled });
    const rejection = expect(task).rejects.toThrow("Scan cancelled");
    expect(live).toHaveBeenCalledTimes(1);
    expect(legacy).not.toHaveBeenCalled();

    // Models blur, camera replacement, or timeout retiring this request while
    // the uncancellable native promise is still in flight.
    cancelled = true;
    if (outcome === "rejected") native.reject(new Error("Old camera was removed"));
    else native.resolve(outcome === "selected" ? liveResult : { ...liveResult, selectedIndex: null });

    await rejection;
    expect(legacy).not.toHaveBeenCalled();
  },
);

test.each([true, false])("cancellation while the video scan is in flight discards its eventual result (live fallback=%s)", async fromLive => {
  const nativeVideo = deferred<unknown>();
  const recordingStarted = deferred<void>();
  let cancelled = false;
  const legacy = jest.fn(() => { recordingStarted.resolve(); return nativeVideo.promise; });
  const task = scanSoloTarget({
    live: fromLive ? async () => ({ ...liveResult, selectedIndex: null }) : undefined,
    legacy, isCancelled: () => cancelled,
  });
  const rejection = expect(task).rejects.toThrow("Scan cancelled");
  await recordingStarted.promise;
  cancelled = true;
  nativeVideo.resolve(legacyResult);
  await rejection;
  expect(legacy).toHaveBeenCalledTimes(1);
});

test.each([
  ["live envelope returned by video scan", liveResult],
  ["unknown native source", { ...legacyResult, source: "demo" }],
  ["selected index with no candidates", { ...legacyResult, candidates: [] }],
  ["invalid geometry", { ...legacyResult, candidates: [{ corners: [null], confidence: 0.8 }] }],
])("invalid legacy response (%s) rejects without further recordings", async (_label, response) => {
  const legacy = jest.fn(async () => response);
  await expect(scanSoloTarget({ legacy, isCancelled: () => false })).rejects.toThrow("Invalid target scan result");
  expect(legacy).toHaveBeenCalledTimes(1);
});

test("a legacy recording or detector failure is returned to the caller, not retried", async () => {
  const failure = new Error("Recording was interrupted");
  const legacy = jest.fn(async () => { throw failure; });
  await expect(scanSoloTarget({
    live: async () => { throw new Error("Live scan unavailable"); }, legacy, isCancelled: () => false,
  })).rejects.toBe(failure);
  expect(legacy).toHaveBeenCalledTimes(1);
});
