import { createSoloFramingGuide, type SoloFramingBox } from "../features/game/flow/soloFramingGuide";
import { projectSoloTrackingEvent, type SoloNativeTrackingEvent } from "../features/game/flow/soloTrackingGeometry";

// Synthetic native-shaped observations exercise the real projection/controller
// boundary. These are not video detections or proof of physical-device tracking.
const viewport = { width: 390, height: 844 };
const native = (box: SoloFramingBox, confidence = 0.9): SoloNativeTrackingEvent => ({
  state: "tracking", box, confidence, frameWidth: 720, frameHeight: 1280,
});
const initialBox = { x: 0.25, y: 0.24, width: 0.40, height: 0.42 };

test("a continuous 24-second handheld stream follows new dog bounds instead of pinning the acquired box", () => {
  const guide = createSoloFramingGuide();
  const observedX: number[] = [];
  for (let timestampMs = 0; timestampMs <= 24000; timestampMs += 200) {
    const sample = native({ ...initialBox, x: initialBox.x + 0.15 * timestampMs / 24000 });
    const observation = projectSoloTrackingEvent({ nativeEvent: sample }, viewport, timestampMs)!;
    const snapshot = guide.update(observation, timestampMs);
    expect(snapshot.phase).toBe("tracking");
    expect(snapshot.visibility).toBe("good");
    expect(snapshot.box).toEqual(observation.box);
    observedX.push(snapshot.box!.x);
    // The last tracked snapshot must own its bounds rather than the callback's object.
    observation.box!.x = -4;
    expect(guide.getSnapshot().box!.x).toBeGreaterThan(0);
  }
  expect(observedX).toHaveLength(121);
  expect(observedX.every((x, index) => index === 0 || x > observedX[index - 1])).toBe(true);
  expect(observedX.at(-1)! - observedX[0]).toBeGreaterThan(0.15);
});

test("a weak or lost native stream expires the old box and reacquires the dog's new location", () => {
  const guide = createSoloFramingGuide();
  const first = projectSoloTrackingEvent(native(initialBox), viewport, 0)!;
  guide.update(first, 0);
  const weak = projectSoloTrackingEvent(native({ ...initialBox, x: 0.55 }, 0.1), viewport, 300)!;
  expect(guide.update(weak, 300)).toMatchObject({ phase: "tracking", visibility: "unknown", box: first.box });
  const atGrace = projectSoloTrackingEvent({ state: "lost" }, viewport, 550)!;
  expect(guide.update(atGrace, 550).box).toEqual(first.box);
  const expired = projectSoloTrackingEvent({ state: "lost" }, viewport, 551)!;
  expect(guide.update(expired, 551)).toMatchObject({ phase: "lost", visibility: "unknown" });
  expect(guide.getSnapshot().box).toBeUndefined();

  const reacquired = projectSoloTrackingEvent({ nativeEvent: native({ ...initialBox, x: 0.43, y: 0.32 }) }, viewport, 800)!;
  const snapshot = guide.update(reacquired, 800);
  expect(snapshot).toMatchObject({ phase: "tracking", visibility: "good", box: reacquired.box });
  expect(snapshot.box).not.toEqual(first.box);
});

test("provider unavailability clears the box immediately, then a new source starts with fresh geometry", () => {
  const guide = createSoloFramingGuide();
  const old = projectSoloTrackingEvent(native(initialBox), viewport, 5000)!;
  guide.update(old, 5000);
  const unavailable = projectSoloTrackingEvent({ state: "unavailable" }, viewport, 5100)!;
  expect(guide.update(unavailable, 5100)).toMatchObject({ phase: "unavailable", visibility: "unknown" });
  expect(guide.getSnapshot().box).toBeUndefined();

  // The hook resets the guide when the camera/viewport changes. The next source
  // must not inherit the previous box or its monotonic timestamp baseline.
  guide.reset();
  expect(guide.getSnapshot().box).toBeUndefined();
  const newSource = { ...native({ x: 0.12, y: 0.25, width: 0.30, height: 0.35 }), frameWidth: 1280, frameHeight: 720 };
  const observation = projectSoloTrackingEvent(newSource, { width: 844, height: 390 }, 20)!;
  expect(guide.update(observation, 20)).toMatchObject({ phase: "tracking", visibility: "good", box: observation.box });
  expect(guide.getSnapshot().box).not.toEqual(old.box);
});
