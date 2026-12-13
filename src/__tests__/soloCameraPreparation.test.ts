import { createSoloCameraPreparation } from "../features/game/flow/soloCameraPreparation";

// Native event/clock contract fixtures only. No camera or Apple Vision execution.
const clock = { recording: false, hostTimestampMs: 1000, videoElapsedMs: 0 };
const frame = (hostTimestampMs = 1001) => ({ hostTimestampMs, timestampMs: 999001,
  state: "unknown", animalCount: 0, frameWidth: 720, frameHeight: 1280, keypoints: {} });
beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

test("requires a clock barrier and a fresh stream frame, but does not require a dog or successful pose", async () => {
  const gate = createSoloCameraPreparation();
  const nativeRecord = jest.fn();
  const recording = gate.promise.then(() => { gate.assertReady(); nativeRecord(); });
  expect(gate.receive(frame())).toBe(false);
  gate.setClock(clock);
  expect(gate.receive(frame(999))).toBe(false);
  expect(nativeRecord).not.toHaveBeenCalled();
  expect(gate.receive({ nativeEvent: frame(1000) })).toBe(true);
  await recording;
  expect(nativeRecord).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
});

test("cancel before readiness cannot call recordAsync or be revived by a late event", async () => {
  const gate = createSoloCameraPreparation();
  const nativeRecord = jest.fn();
  const recording = gate.promise.then(() => { gate.assertReady(); nativeRecord(); });
  const rejected = expect(recording).rejects.toThrow("cancelled");
  gate.setClock(clock); gate.cancel();
  expect(gate.receive(frame())).toBe(false);
  await rejected;
  expect(nativeRecord).not.toHaveBeenCalled();
});

test("cancel after acknowledgement but before its continuation still prevents recording", async () => {
  const gate = createSoloCameraPreparation();
  const nativeRecord = jest.fn();
  const recording = gate.promise.then(() => { gate.assertReady(); nativeRecord(); });
  const rejected = expect(recording).rejects.toThrow("cancelled");
  gate.setClock(clock); gate.receive(frame()); gate.cancel();
  await rejected;
  expect(nativeRecord).not.toHaveBeenCalled();
});

test("missing frames time out, and later clock/frame arrivals cannot revive readiness", async () => {
  const gate = createSoloCameraPreparation();
  const rejected = expect(gate.promise).rejects.toThrow("did not become ready");
  gate.setClock(clock); jest.advanceTimersByTime(5000);
  gate.setClock({ ...clock, hostTimestampMs: 2000 });
  expect(gate.receive(frame(2001))).toBe(false);
  await rejected;
  expect(() => gate.assertReady()).toThrow();
});

test("a native unavailable event rejects preparation instead of acknowledging zero-size output", async () => {
  const gate = createSoloCameraPreparation();
  const rejected = expect(gate.promise).rejects.toThrow("pose stream is unavailable");
  gate.setClock(clock);
  expect(gate.receive({ nativeEvent: { ...frame(), availability: "unavailable", frameWidth: 0, frameHeight: 0 } })).toBe(false);
  await rejected;
});

test.each([undefined, {}, { ...clock, recording: true }, { ...clock, hostTimestampMs: 0 }, { ...clock, hostTimestampMs: NaN }])(
  "an invalid or already-recording native clock fails closed: %j", async invalid => {
    const gate = createSoloCameraPreparation();
    const rejected = expect(gate.promise).rejects.toThrow("clock was unavailable");
    gate.setClock(invalid);
    await rejected;
    expect(gate.receive(frame())).toBe(false);
  });

test.each([
  { frameWidth: 0 }, { frameHeight: NaN }, { timestampMs: -1 }, { hostTimestampMs: undefined },
  { animalCount: 1.5 }, { state: "tracking" }, { keypoints: [] },
])("malformed evidence cannot start recording, but a later valid stream frame can: %j", async invalid => {
  const gate = createSoloCameraPreparation();
  gate.setClock(clock);
  expect(gate.receive({ ...frame(), ...invalid })).toBe(false);
  expect(() => gate.assertReady()).toThrow("has not completed");
  expect(gate.receive(frame())).toBe(true);
  await gate.promise;
  expect(() => gate.assertReady()).not.toThrow();
});

test("a new request has an independent barrier and cannot reuse an earlier request's queued result", async () => {
  const old = createSoloCameraPreparation();
  const rejected = expect(old.promise).rejects.toThrow();
  old.setClock(clock); old.cancel(); await rejected;
  const next = createSoloCameraPreparation();
  next.setClock({ ...clock, hostTimestampMs: 3000 });
  expect(old.receive(frame(3001))).toBe(false);
  expect(next.receive(frame(2000))).toBe(false);
  expect(next.receive({ ...frame(3001), state: "pose", animalCount: 1 })).toBe(true);
  await next.promise;
});
