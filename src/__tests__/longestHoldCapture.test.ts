import { createLongestHoldCapture } from "../features/game/flow/longestHoldCapture";
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (error: Error) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const setup = () => {
  const clip = deferred<{ uri: string }>();
  const clock = deferred<{ recording: boolean; videoElapsedMs: number; hostTimestampMs: number }>();
  const record = jest.fn(() => clip.promise), stop = jest.fn(), markCue = jest.fn(() => clock.promise), onComplete = jest.fn(), onDiscard = jest.fn();
  const controller = createLongestHoldCapture({ timeLimit: 20, record, stop, markCue, onComplete, onDiscard });
  return { controller, clip, clock, record, stop, markCue, onComplete, onDiscard };
};
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });
test("records first, then waits for native start and an actual movie clock before the cue", async () => {
  const t = setup(); t.controller.start(); t.controller.start();
  expect(t.record).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(1500); expect(t.controller.getSnapshot().phase).toBe("starting");
  t.controller.recordingStarted(); jest.advanceTimersByTime(2999); expect(t.markCue).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1); expect(t.controller.getSnapshot().phase).toBe("cueing");
  jest.advanceTimersByTime(100); t.clock.resolve({ recording: true, videoElapsedMs: 3100, hostTimestampMs: 4600 }); await flush();
  expect(t.controller.getSnapshot()).toMatchObject({ phase: "running", elapsed: 0 });
  expect(t.controller).not.toHaveProperty("finish");
  jest.advanceTimersByTime(19999); expect(t.stop).not.toHaveBeenCalled();
  expect(t.controller.getSnapshot().phase).toBe("running");
  jest.advanceTimersByTime(1); expect(t.stop).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(800); expect(t.onComplete).not.toHaveBeenCalled();
  t.clip.resolve({ uri: "file:///clip.mov" }); await flush();
  expect(t.onComplete).toHaveBeenCalledWith({ uri: "file:///clip.mov" }, { cueVideoMs: 3100, cueUncertaintyMs: 350, elapsedSeconds: 20, capped: true });
  expect(jest.getTimerCount()).toBe(0);
});
test.each([1, 4200, 19999])("Stop/reset at %s ms discards the round and returns to setup without review", async elapsedMs => {
  const t = setup(); t.controller.start(); t.controller.recordingStarted(); jest.advanceTimersByTime(3000);
  t.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  jest.advanceTimersByTime(elapsedMs); t.controller.reset();
  expect(t.controller.getSnapshot()).toMatchObject({ phase: "setup", elapsed: 0, countdown: 3, capturePending: true });
  expect(t.stop).toHaveBeenCalledTimes(1);
  t.controller.start(); expect(t.record).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(20000); expect(t.onComplete).not.toHaveBeenCalled();
  t.clip.resolve({ uri: "file:///aborted.mov" }); await flush();
  expect(t.onDiscard).toHaveBeenCalledWith("file:///aborted.mov");
  expect(t.onComplete).not.toHaveBeenCalled();
  expect(t.controller.getSnapshot()).toMatchObject({ phase: "setup", elapsed: 0, capturePending: false });
  expect(jest.getTimerCount()).toBe(0);
});
test("cancelled pre-roll is discarded and cannot open review", async () => {
  const t = setup(); t.controller.start(); t.controller.recordingStarted(); jest.advanceTimersByTime(1000); t.controller.reset();
  expect(t.stop).toHaveBeenCalledTimes(1); expect(t.controller.getSnapshot().capturePending).toBe(true);
  t.controller.start(); expect(t.record).toHaveBeenCalledTimes(1);
  t.clip.resolve({ uri: "file:///cancel.mov" }); await flush();
  expect(t.onDiscard).toHaveBeenCalledWith("file:///cancel.mov"); expect(t.onComplete).not.toHaveBeenCalled();
  expect(t.controller.getSnapshot()).toMatchObject({ phase: "setup", capturePending: false });
});
test("late clock reply cannot restart a cancelled round", async () => {
  const t = setup(); t.controller.start(); t.controller.recordingStarted(); jest.advanceTimersByTime(3000); t.controller.reset();
  t.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  expect(t.controller.getSnapshot().phase).toBe("setup");
});
test("delayed or invalid clocks do not start a scoreable round", async () => {
  const t = setup(); t.controller.start(); t.controller.recordingStarted(); jest.advanceTimersByTime(3600);
  t.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  expect(t.controller.getSnapshot().phase).toBe("interrupted"); expect(t.stop).toHaveBeenCalledTimes(1);
});
test("time limit is gameplay time after the cue, not Ready or file finalization", async () => {
  const t = setup(); t.controller.start(); t.controller.recordingStarted(); jest.advanceTimersByTime(3000);
  t.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  jest.advanceTimersByTime(20000); expect(t.controller.getSnapshot()).toMatchObject({ phase: "finishing", elapsed: 20 });
  jest.advanceTimersByTime(2000); expect(t.onComplete).not.toHaveBeenCalled();
  t.clip.resolve({ uri: "file:///limit.mov" }); await flush();
  expect(t.onComplete.mock.calls[0][1]).toMatchObject({ elapsedSeconds: 20, capped: true });
});
test("cancelling after the timer ends but before the native file arrives still discards it", async () => {
  const t = setup(); t.controller.start(); t.controller.recordingStarted(); jest.advanceTimersByTime(3000);
  t.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  jest.advanceTimersByTime(20000); expect(t.controller.getSnapshot().phase).toBe("finishing");
  t.controller.reset(); t.clip.resolve({ uri: "file:///cancelled-finalization.mov" }); await flush();
  expect(t.onDiscard).toHaveBeenCalledWith("file:///cancelled-finalization.mov");
  expect(t.onComplete).not.toHaveBeenCalled();
  expect(t.controller.getSnapshot()).toMatchObject({ phase: "setup", capturePending: false });
});
test("unexpected early native stop is an interruption, not a valid hold", async () => {
  const t = setup(); t.controller.start(); t.controller.recordingStarted(); jest.advanceTimersByTime(3000);
  t.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  jest.advanceTimersByTime(1000); t.clip.resolve({ uri: "file:///early.mov" }); await flush();
  expect(t.controller.getSnapshot().phase).toBe("interrupted"); expect(t.onComplete).not.toHaveBeenCalled(); expect(t.onDiscard).toHaveBeenCalled();
});
test("missing native start times out instead of starting a stopwatch", async () => {
  const t = setup(); t.controller.start(); jest.advanceTimersByTime(10000);
  expect(t.controller.getSnapshot().phase).toBe("interrupted"); expect(t.stop).toHaveBeenCalledTimes(1);
});
test("a missing cue clock interrupts the round and a late response cannot revive it", async () => {
  const t = setup(); t.controller.start(); t.controller.recordingStarted(); jest.advanceTimersByTime(6000);
  expect(t.controller.getSnapshot().phase).toBe("interrupted");
  t.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  expect(t.controller.getSnapshot().phase).toBe("interrupted"); expect(t.onComplete).not.toHaveBeenCalled();
});
test("a file arriving after finalization timeout is discarded and never reviewed", async () => {
  const t = setup(); t.controller.start(); t.controller.recordingStarted(); jest.advanceTimersByTime(3000);
  t.clock.resolve({ recording: true, videoElapsedMs: 3000, hostTimestampMs: 3000 }); await flush();
  jest.advanceTimersByTime(20000); jest.advanceTimersByTime(10000);
  expect(t.controller.getSnapshot().phase).toBe("interrupted"); expect(t.stop).toHaveBeenCalledTimes(1);
  t.clip.resolve({ uri: "file:///late.mov" }); await flush();
  expect(t.onDiscard).toHaveBeenCalledWith("file:///late.mov"); expect(t.onComplete).not.toHaveBeenCalled();
  expect(t.controller.getSnapshot().capturePending).toBe(false);
});
