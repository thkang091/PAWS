import { createSoloMatWatch, MAT_OUT_MS } from "../features/game/flow/soloMatWatch";
import type { TargetPoint, TargetQuad } from "../features/game/flow/soloTargetGeometry";
import type { TargetEvent } from "../features/game/flow/soloTargetTracking";

// A stand-in for the native tracker: it follows any seeded shape while the camera pans, and gives up
// when a corner nears the edge or the dog covers the mat. This checks the rule, not real tracking.
const locked: TargetQuad = [{ x: .3, y: .4 }, { x: .7, y: .4 }, { x: .7, y: .7 }, { x: .3, y: .7 }];
const shift = (quad: readonly TargetPoint[], x: number) => quad.map(p => ({ x: p.x + x, y: p.y })) as unknown as TargetQuad;

function round(options: { pan: (ms: number) => number; covered?: (ms: number) => boolean; plainFloor?: boolean; ms?: number }) {
  const pan = (ms: number) => ms < 0 ? 0 : options.pan(ms);
  let now = -500, sequence = 0, seeded: { id: string; corners: TargetQuad; pan: number; lost: boolean } =
    { id: "locked", corners: locked, pan: 0, lost: false };
  const watch = createSoloMatWatch(corners => {
    seeded = { id: `again-${++sequence}`, corners, pan: pan(now), lost: false };
    return { id: seeded.id };
  });
  watch.lock(locked, "locked");
  let cancelledAt: number | null = null, frameId = 0;
  for (now = -500; now <= (options.ms ?? 8000); now += 100) {
    if (now === 0) watch.startRound();
    const corners = shift(seeded.corners, pan(now) - seeded.pan);
    const isMat = Math.abs(seeded.corners[0].y - .4) < 1e-9;
    if (corners.some(p => p.x < .01 || p.x > .99) || isMat && options.covered?.(now) || !isMat && options.plainFloor) seeded.lost = true;
    const event: TargetEvent = { version: 1, seedId: seeded.id, frameId: ++frameId, hostTimeMs: 10_000 + now, frameWidth: 720, frameHeight: 1280,
      phase: seeded.lost ? "lost" : "tracking", corners: seeded.lost ? null : corners, confidence: seeded.lost ? 0 : .9 };
    if (watch.receive(event) && cancelledAt === null) cancelledAt = now;
  }
  return { cancelledAt, watch };
}

test("a mat that stays in view never cancels the round", () => {
  expect(round({ pan: ms => .1 * Math.sin(ms / 700) }).cancelledAt).toBeNull();
});

test("a dog covering the mat does not cancel, however long it stays", () => {
  expect(round({ pan: () => 0, covered: ms => ms > 1000 }).cancelledAt).toBeNull();
  expect(round({ pan: ms => .1 * Math.sin(ms / 700), covered: ms => ms > 1000 && ms < 6000 }).cancelledAt).toBeNull();
});

test.each([false, true])("turning the camera away cancels after the wait (plain floor: %s)", plainFloor => {
  // The right side of the mat reaches the edge about 1.4 s after the camera starts to turn at 2 s.
  const { cancelledAt } = round({ pan: ms => ms < 2000 ? 0 : Math.min(.8, (ms - 2000) * .0002), plainFloor });
  expect(cancelledAt).toBeGreaterThanOrEqual(3400 + MAT_OUT_MS - 200);
  expect(cancelledAt).toBeLessThanOrEqual(3400 + MAT_OUT_MS + 300);
});

test("a short look away does not cancel once the mat is back", () => {
  const pan = (ms: number) => ms > 2000 && ms < 4000 ? .5 * Math.sin((ms - 2000) / 2000 * Math.PI) : 0;
  expect(round({ pan }).cancelledAt).toBeNull();
});

test("time out of view before Start does not count", () => {
  const watch = createSoloMatWatch(() => ({ id: "again" }));
  const edge = shift(locked, .295);
  watch.lock(edge, "locked");
  const at = (hostTimeMs: number) => watch.receive({ version: 1, seedId: "again", frameId: hostTimeMs, hostTimeMs, frameWidth: 720, frameHeight: 1280, phase: "lost", corners: null, confidence: 0 });
  at(1000); at(1700); at(5000);
  watch.startRound();
  expect(at(5100)).toBe(false);
  expect(at(5100 + MAT_OUT_MS - 1)).toBe(false);
  expect(at(5100 + MAT_OUT_MS)).toBe(true);
});

test("the reference uses the mat's latest position in the recording before the cue", () => {
  const { watch } = round({ pan: ms => ms * .00005, ms: 3000 });
  const reference = watch.reference({ videoElapsedMs: 3100, hostTimestampMs: 13_050 })!;
  expect(reference.timestampMs).toBeCloseTo(3050);
  expect(reference.polygon[0].x).toBeCloseTo(.45);
  expect(reference).toMatchObject({ frameWidth: 720, frameHeight: 1280 });
  expect(watch.reference({ videoElapsedMs: 10, hostTimestampMs: 20_000 })).toBeNull();
});
