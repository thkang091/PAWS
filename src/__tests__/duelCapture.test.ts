import { createDuelCapture } from "../features/game/duel/duelCapture";

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
const setup = (overrides: Partial<Parameters<typeof createDuelCapture>[0]> = {}) => {
  const clip = deferred<{ uri: string }>();
  const ack = deferred<boolean>();
  const record = jest.fn(() => clip.promise), stop = jest.fn(), acknowledge = jest.fn(() => ack.promise);
  const complete = jest.fn(), discard = jest.fn(), interrupted = jest.fn();
  const capture = createDuelCapture({ startsAtMs: 8000, endsAtMs: 28000, serverNowMs: 0,
    record, stop, acknowledge, complete, discard, interrupted, ...overrides });
  return { capture, clip, ack, record, stop, acknowledge, complete, discard, interrupted };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

test("does not infer native recording from a running promise or the passage of time", async () => {
  const t = setup(); t.capture.start(); jest.advanceTimersByTime(8000);
  expect(t.acknowledge).not.toHaveBeenCalled(); expect(t.interrupted).toHaveBeenCalledTimes(1);
  expect(t.stop).toHaveBeenCalledTimes(1);
  t.clip.resolve({ uri: "file:///late.mov" }); await flush();
  expect(t.complete).not.toHaveBeenCalled(); expect(t.discard).toHaveBeenCalledWith("file:///late.mov");
});

test("records pre-roll and only completes after native start, server ACK and the entire scheduled round", async () => {
  const t = setup(); t.capture.start(); t.capture.start();
  jest.advanceTimersByTime(1000); t.capture.nativeStarted(); t.capture.nativeStarted();
  expect(t.acknowledge).toHaveBeenCalledTimes(1); t.ack.resolve(true); await flush();
  jest.advanceTimersByTime(26999); expect(t.stop).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1); expect(t.stop).toHaveBeenCalledTimes(1); expect(t.complete).not.toHaveBeenCalled();
  t.clip.resolve({ uri: "file:///full.mov" }); await flush();
  expect(t.record).toHaveBeenCalledTimes(1); expect(t.complete).toHaveBeenCalledWith({ uri: "file:///full.mov" });
  expect(t.interrupted).not.toHaveBeenCalled(); expect(jest.getTimerCount()).toBe(0);
});

test.each([1000, 10000, 27999, 28001])("user cancellation at %sms discards even a late camera completion", async elapsed => {
  const t = setup(); t.capture.start(); t.capture.nativeStarted(); t.ack.resolve(true); await flush();
  jest.advanceTimersByTime(elapsed); t.capture.cancel(); t.capture.cancel();
  t.clip.resolve({ uri: "file:///cancelled.mov" }); await flush();
  expect(t.complete).not.toHaveBeenCalled(); expect(t.discard).toHaveBeenCalledWith("file:///cancelled.mov");
  expect(t.stop).toHaveBeenCalledTimes(1); expect(jest.getTimerCount()).toBe(0);
});

test("an early native completion is not a complete round", async () => {
  const t = setup(); t.capture.start(); t.capture.nativeStarted(); t.ack.resolve(true); await flush();
  jest.advanceTimersByTime(18000); t.clip.resolve({ uri: "file:///short.mov" }); await flush();
  expect(t.complete).not.toHaveBeenCalled(); expect(t.discard).toHaveBeenCalledWith("file:///short.mov");
  expect(t.interrupted).toHaveBeenCalledTimes(1);
});

test("a late ACK cannot revive an interrupted round", async () => {
  const t = setup(); t.capture.start(); t.capture.nativeStarted(); jest.advanceTimersByTime(8000);
  t.ack.resolve(true); await flush(); jest.advanceTimersByTime(20000);
  t.clip.resolve({ uri: "file:///late-ack.mov" }); await flush();
  expect(t.interrupted).toHaveBeenCalledTimes(1); expect(t.complete).not.toHaveBeenCalled();
});

test("server rejection interrupts capture and discards the clip", async () => {
  const t = setup(); t.capture.start(); t.capture.nativeStarted(); t.ack.resolve(false); await flush();
  t.clip.resolve({ uri: "file:///rejected.mov" }); await flush();
  expect(t.interrupted).toHaveBeenCalledTimes(1); expect(t.complete).not.toHaveBeenCalled(); expect(t.discard).toHaveBeenCalled();
});

test("a missed or malformed schedule never opens the camera", () => {
  const missed = setup({ serverNowMs: 8000 }); missed.capture.start();
  expect(missed.record).not.toHaveBeenCalled(); expect(missed.interrupted).toHaveBeenCalledTimes(1);
  const malformed = setup({ endsAtMs: NaN }); malformed.capture.start();
  expect(malformed.record).not.toHaveBeenCalled(); expect(malformed.interrupted).toHaveBeenCalledTimes(1);
});

test("file finalization timeout cannot later produce a reviewable recording", async () => {
  const t = setup(); t.capture.start(); t.capture.nativeStarted(); t.ack.resolve(true); await flush();
  jest.advanceTimersByTime(40000); expect(t.interrupted).toHaveBeenCalledTimes(1);
  t.clip.resolve({ uri: "file:///too-late.mov" }); await flush();
  expect(t.complete).not.toHaveBeenCalled(); expect(t.discard).toHaveBeenCalledWith("file:///too-late.mov");
});
