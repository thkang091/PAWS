import { createLongestHoldLive } from "../features/game/flow/longestHoldLive";

type Frame = Parameters<ReturnType<typeof createLongestHoldLive>["accept"]>[0];
function frame(timestampMs: number, pose: "sit" | "down" | "other" | "unknown" = "sit"): Frame {
  const coordinates = pose === "sit"
    ? { neck: [0.4, 0.25], tailBottom: [0.65, 0.65], FrontElbow: [0.4, 0.42], FrontKnee: [0.4, 0.62], FrontPaw: [0.4, 0.8], BackElbow: [0.61, 0.65], BackKnee: [0.68, 0.7], BackPaw: [0.7, 0.8] }
    : pose === "down"
      ? { neck: [0.4, 0.67], tailBottom: [0.7, 0.73], FrontElbow: [0.42, 0.76], FrontKnee: [0.39, 0.78], FrontPaw: [0.36, 0.8], BackElbow: [0.68, 0.75], BackKnee: [0.72, 0.78], BackPaw: [0.76, 0.8] }
      : { neck: [0.4, 0.3], tailBottom: [0.7, 0.31], FrontElbow: [0.4, 0.47], FrontKnee: [0.4, 0.64], FrontPaw: [0.4, 0.8], BackElbow: [0.7, 0.48], BackKnee: [0.7, 0.64], BackPaw: [0.7, 0.8] };
  const keypoints: Frame["keypoints"] = {};
  Object.entries(coordinates).forEach(([joint, [x, y]]) => {
    const names = joint === "neck" || joint === "tailBottom" ? [joint] : [`left${joint}`, `right${joint}`];
    names.forEach(name => { keypoints[name] = { x, y, confidence: 0.95 }; });
  });
  return { timestampMs, state: pose === "unknown" ? "unknown" : "pose", animalCount: 1,
    frameWidth: 1000, frameHeight: 1000, keypoints };
}
function holding() {
  const live = createLongestHoldLive("sit");
  [0, 200, 400, 600].forEach(timestamp => live.accept(frame(timestamp)));
  expect(live.getSnapshot()).toBe("holding");
  return live;
}

test("confirms the target only after 600 ms of consecutive frame PTS", () => {
  const live = createLongestHoldLive("sit");
  expect(live.accept(frame(1000))).toBe("waiting");
  expect(live.accept(frame(1300))).toBe("waiting");
  expect(live.accept(frame(1599))).toBe("waiting");
  expect(live.accept(frame(1600))).toBe("holding");
});

test("first known non-target clears holding immediately, then confirms changed after 500 ms", () => {
  const live = holding();
  expect(live.accept(frame(700, "other"))).toBe("waiting");
  expect(live.accept(frame(1000, "other"))).toBe("waiting");
  expect(live.accept(frame(1199, "down"))).toBe("waiting");
  expect(live.accept(frame(1200, "down"))).toBe("changed");
});

test("non-target posture before any confirmed hold never says changed", () => {
  const live = createLongestHoldLive("sit");
  [0, 500, 1000, 1500].forEach(timestamp => expect(live.accept(frame(timestamp, "other"))).toBe("waiting"));
});

test("unknown is immediate and resets the streak without forgetting an earlier hold", () => {
  const live = holding();
  expect(live.accept(frame(700, "unknown"))).toBe("unclear");
  expect(live.accept(frame(800, "other"))).toBe("waiting");
  expect(live.accept(frame(1200, "other"))).toBe("waiting");
  expect(live.accept(frame(1300, "other"))).toBe("changed");
});

test("unknown interrupts an unconfirmed target and requires a new full 600 ms", () => {
  const live = createLongestHoldLive("sit");
  live.accept(frame(0)); live.accept(frame(400));
  expect(live.accept(frame(500, "unknown"))).toBe("unclear");
  expect(live.accept(frame(600))).toBe("waiting");
  expect(live.accept(frame(1000))).toBe("waiting");
  expect(live.accept(frame(1200))).toBe("holding");
});

test("a sample gap above 500 ms is unclear and does not seed a new streak", () => {
  const live = holding();
  expect(live.accept(frame(1101, "other"))).toBe("unclear");
  expect(live.accept(frame(1200, "other"))).toBe("waiting");
  expect(live.accept(frame(1601, "other"))).toBe("waiting");
  expect(live.accept(frame(1700, "other"))).toBe("changed");
});

test("a gap exactly at the threshold remains eligible", () => {
  const live = createLongestHoldLive("sit");
  live.accept(frame(0));
  expect(live.accept(frame(500))).toBe("waiting");
  expect(live.accept(frame(600))).toBe("holding");
});

test.each([100, 600, NaN, Infinity, -1])("stale or invalid timestamp %s resets the streak but keeps its high-water mark", timestamp => {
  const live = holding();
  expect(live.accept(frame(timestamp))).toBe("unclear");
  expect(live.accept(frame(599))).toBe("unclear");
  expect(live.accept(frame(700, "other"))).toBe("waiting");
  expect(live.accept(frame(1100, "other"))).toBe("waiting");
  expect(live.accept(frame(1200, "other"))).toBe("changed");
});

test("waiting in the JS queue cannot turn repeated old frames into holding", () => {
  jest.useFakeTimers();
  try {
    const live = createLongestHoldLive("sit");
    expect(live.accept(frame(100))).toBe("waiting");
    jest.advanceTimersByTime(10000);
    expect(live.accept(frame(100))).toBe("unclear");
    expect(live.accept(frame(200))).toBe("waiting");
    jest.advanceTimersByTime(10000);
    expect(live.accept(frame(400))).toBe("waiting");
    expect(live.accept(frame(799))).toBe("waiting");
    expect(live.accept(frame(800))).toBe("holding");
  } finally { jest.useRealTimers(); }
});

test("reset forgets prior holds and PTS and can select a different target", () => {
  const live = holding();
  expect(live.reset("down")).toBe("waiting");
  [0, 300, 600].forEach(timestamp => expect(live.accept(frame(timestamp, "sit"))).toBe("waiting"));
  expect(live.accept(frame(700, "down"))).toBe("waiting");
  expect(live.accept(frame(1000, "down"))).toBe("waiting");
  expect(live.accept(frame(1300, "down"))).toBe("holding");
  expect(live.reset()).toBe("waiting");
  expect(live.accept(frame(0, "down"))).toBe("waiting");
});

test("returning to target after a change starts a new confirmation interval", () => {
  const live = holding();
  live.accept(frame(700, "other")); live.accept(frame(1200, "other"));
  expect(live.getSnapshot()).toBe("changed");
  expect(live.accept(frame(1300))).toBe("waiting");
  expect(live.accept(frame(1800))).toBe("waiting");
  expect(live.accept(frame(1900))).toBe("holding");
});

// Synthetic translation reproduces a dog settling after its first pose-shaped
// frame. It does not establish real-dog or camera-motion detection accuracy.
function shifted(timestampMs: number, pose: "sit" | "down", dx = .12): Frame {
  const value = frame(timestampMs, pose);
  Object.values(value.keypoints).forEach(point => { point.x += dx; });
  return value;
}

test.each(["sit", "down"] as const)("live %s can establish a fresh anchor after pre-confirmation movement", pose => {
  const live = createLongestHoldLive(pose);
  expect(live.accept(frame(0, pose))).toBe("waiting");
  expect(live.accept(shifted(125, pose))).toBe("unclear");
  expect(live.accept(shifted(250, pose))).toBe("waiting");
  expect(live.accept(shifted(450, pose))).toBe("waiting");
  expect(live.accept(shifted(650, pose))).toBe("waiting");
  expect(live.accept(shifted(849, pose))).toBe("waiting");
  expect(live.accept(shifted(850, pose))).toBe("holding");
});

test("repeated pre-confirmation displacement never accumulates a hold across resets", () => {
  const live = createLongestHoldLive("sit");
  for (let index = 0; index < 16; index++) {
    expect(live.accept(index % 2 ? shifted(index * 125, "sit") : frame(index * 125))).not.toBe("holding");
  }
});

test("movement after a confirmed live hold keeps the original anchor and cannot become a silent fresh hold", () => {
  const live = holding();
  expect(live.accept(shifted(700, "sit"))).toBe("changed");
  for (const timestamp of [900, 1100, 1300, 1500]) expect(live.accept(shifted(timestamp, "sit"))).toBe("changed");
});
// SYNTHETIC LEGACY LIVE-STATE CONTRACTS. Hand-authored posture/motion samples
// exercise state transitions only; they do not validate handheld frontal capture.
