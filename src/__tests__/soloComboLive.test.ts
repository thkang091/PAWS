import type { HoldPoseFrame } from "../../modules/paws-pose";
import { createSoloComboLiveTracker } from "../features/game/flow/soloComboLive";
import type { SoloTrick } from "../features/game/flow/soloGameVerification";

// Synthetic anatomy/time fixtures: implementation checks, not animal-model accuracy.
function frame(timestampMs: number, pose: SoloTrick = "sit"): HoldPoseFrame {
  const coordinates = pose === "sit"
    ? { neck: [.4, .25], tailBottom: [.65, .65], FrontElbow: [.4, .42], FrontKnee: [.4, .62], FrontPaw: [.4, .8], BackElbow: [.61, .65], BackKnee: [.68, .7], BackPaw: [.7, .8] }
    : pose === "down"
      ? { neck: [.4, .67], tailBottom: [.7, .73], FrontElbow: [.42, .76], FrontKnee: [.39, .78], FrontPaw: [.36, .8], BackElbow: [.68, .75], BackKnee: [.72, .78], BackPaw: [.76, .8] }
      : { neck: [.4, .3], tailBottom: [.7, .31], FrontElbow: [.4, .47], FrontKnee: [.4, .64], FrontPaw: [.4, .8], BackElbow: [.7, .48], BackKnee: [.7, .64], BackPaw: [.7, .8] };
  const keypoints: HoldPoseFrame["keypoints"] = {};
  for (const [name, [x, y]] of Object.entries(coordinates)) {
    for (const key of name === "neck" || name === "tailBottom" ? [name] : [`left${name}`, `right${name}`]) {
      keypoints[key] = { x, y, confidence: .95 };
    }
  }
  return { timestampMs, keypoints, frameWidth: 1000, frameHeight: 1000, state: "pose", animalCount: 1 };
}
const selected: readonly SoloTrick[] = ["sit", "down", "stand"];
const dwell = (tracker: ReturnType<typeof createSoloComboLiveTracker>, at: number, pose: SoloTrick) => {
  for (let t = at; t <= at + 400; t += 100) tracker.push(frame(t, pose));
  return tracker.getSnapshot();
};

test("the live tracker advances exactly one cue per separately observed 400ms pose", () => {
  const tracker = createSoloComboLiveTracker(selected);
  expect(dwell(tracker, 0, "sit")).toMatchObject({ completedTricks: 1, status: "tracking" });
  expect(dwell(tracker, 500, "down").completedTricks).toBe(2);
  expect(dwell(tracker, 1000, "stand")).toMatchObject({ completedTricks: 3, status: "complete" });
  expect(tracker.push({ ...frame(1500), state: "unknown" }).completedTricks).toBe(3);
});

test.each(["unknown", "missing animal", "multiple", "weak joints"])("%s breaks only the current live dwell, preserving the completed prefix", fault => {
  const tracker = createSoloComboLiveTracker(selected);
  dwell(tracker, 0, "sit");
  tracker.push(frame(500, "down")); tracker.push(frame(600, "down"));
  const unclear = frame(700, "down");
  if (fault === "unknown") unclear.state = "unknown";
  if (fault === "missing animal") unclear.animalCount = 0;
  if (fault === "multiple") unclear.animalCount = 2;
  if (fault === "weak joints") unclear.keypoints.neck.confidence = .1;
  expect(tracker.push(unclear)).toMatchObject({ completedTricks: 1, status: "reacquiring", interrupted: true });
  for (const t of [800, 900, 1000, 1100]) expect(tracker.push(frame(t, "down")).completedTricks).toBe(1);
  expect(tracker.push(frame(1200, "down")).completedTricks).toBe(2);
  expect(dwell(tracker, 1300, "stand")).toMatchObject({ completedTricks: 3, interrupted: true });
});

test("a historical sample gap no longer poisons all later live progress", () => {
  const tracker = createSoloComboLiveTracker(selected);
  dwell(tracker, 0, "sit");
  tracker.push(frame(500, "down")); tracker.push(frame(600, "down"));
  expect(tracker.push(frame(1000, "down"))).toMatchObject({ completedTricks: 1, status: "reacquiring", interrupted: true });
  for (const t of [1100, 1200, 1300]) expect(tracker.push(frame(t, "down")).completedTricks).toBe(1);
  expect(tracker.push(frame(1400, "down")).completedTricks).toBe(2);
});

test("wrong-order guidance does not advance the prefix or erase completed cues", () => {
  const tracker = createSoloComboLiveTracker(selected);
  dwell(tracker, 0, "sit");
  expect(dwell(tracker, 500, "stand")).toMatchObject({ completedTricks: 1, status: "wrong_order", wrongOrderObserved: true });
  expect(dwell(tracker, 1000, "down")).toMatchObject({ completedTricks: 2, wrongOrderObserved: true });
  expect(dwell(tracker, 1500, "stand")).toMatchObject({ completedTricks: 3, wrongOrderObserved: true });
});

test("lingering in the previous trick cannot advance another cue", () => {
  const tracker = createSoloComboLiveTracker(selected);
  dwell(tracker, 0, "sit");
  expect(dwell(tracker, 500, "sit")).toMatchObject({ completedTricks: 1, wrongOrderObserved: false });
  expect(dwell(tracker, 1000, "down").completedTricks).toBe(2);
});

test.each(["stale", "invalid timestamp", "dimension change"])("%s cannot contribute old duration to a new dwell", fault => {
  const tracker = createSoloComboLiveTracker(selected);
  tracker.push(frame(0)); tracker.push(frame(100)); tracker.push(frame(200));
  const changed = frame(fault === "stale" ? 100 : fault === "invalid timestamp" ? NaN : 300);
  if (fault === "dimension change") { changed.frameWidth = 2000; changed.frameHeight = 2000; }
  expect(tracker.push(changed).completedTricks).toBe(0);
  for (const t of [400, 500, 600, 700]) expect(tracker.push(frame(t)).completedTricks).toBe(0);
  expect(tracker.push(frame(800)).completedTricks).toBe(1);
});

test("reset clears the completed prefix, candidate timing and advisory warnings", () => {
  const tracker = createSoloComboLiveTracker(selected);
  dwell(tracker, 0, "sit"); dwell(tracker, 500, "stand");
  expect(tracker.reset()).toEqual({ completedTricks: 0, status: "waiting", interrupted: false, wrongOrderObserved: false });
  expect(dwell(tracker, 0, "sit").completedTricks).toBe(1);
});

test("the selected sequence is copied and invalid configurations are rejected", () => {
  const choices: SoloTrick[] = ["sit", "down", "stand"];
  const tracker = createSoloComboLiveTracker(choices);
  choices[0] = "stand";
  expect(dwell(tracker, 0, "sit").completedTricks).toBe(1);
  expect(() => createSoloComboLiveTracker(["sit", "sit", "stand"])).toThrow();
});
// SYNTHETIC LEGACY LIVE-STATE CONTRACTS. Hand-authored side-view poses exercise
// cue order and interruption handling, not handheld frontal camera accuracy.
