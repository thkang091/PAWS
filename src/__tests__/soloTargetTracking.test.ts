import {
  createSoloTargetTracking, parseTargetTrackingEvent, reprojectTargetQuad,
  TARGET_TRACKING_FRAME_LIMIT, TARGET_TRACKING_TTL_MS, type TargetEvent,
} from "../features/game/flow/soloTargetTracking";
import { type TargetQuad } from "../features/game/flow/soloTargetGeometry";

// Synthetic native-shaped events test ordering, coordinate ownership and lifecycle.
// They are not evidence of tracking accuracy on a real camera.
const square: TargetQuad = [{ x: .2, y: .2 }, { x: .8, y: .2 }, { x: .8, y: .8 }, { x: .2, y: .8 }];
const size = { width: 720, height: 1280 };
const event = (frameId: number, hostTimeMs: number, patch: Partial<TargetEvent> = {}): TargetEvent => ({
  version: 1, seedId: null, frameId, hostTimeMs, frameWidth: size.width, frameHeight: size.height,
  phase: "idle", corners: null, confidence: 0, ...patch,
});
const tracking = (frameId: number, hostTimeMs: number, seedId: string, corners = square) =>
  event(frameId, hostTimeMs, { seedId, corners, phase: "tracking", confidence: .9 });
function harness() {
  let receiptTime = 0;
  const controller = createSoloTargetTracking({ now: () => receiptTime });
  return { controller, at: (time: number) => { receiptTime = time; } };
}

test("native wrapper parsing owns its geometry and keeps upright video coordinates", () => {
  const input = tracking(4, 1_000_000, "seed-a", square.map(p => ({ ...p })) as unknown as TargetQuad);
  const parsed = parseTargetTrackingEvent({ nativeEvent: input })!;
  expect(parsed).toEqual(input);
  expect(parsed.corners).not.toBe(input.corners);
  input.corners![0].x = .7;
  expect(parsed.corners![0]).toEqual({ x: .2, y: .2 });
  expect(Object.isFrozen(parsed.corners![0])).toBe(true);
});

test.each([
  { version: 2 }, { frameId: -1 }, { frameId: 1.5 }, { frameId: Number.MAX_SAFE_INTEGER + 1 },
  { hostTimeMs: Infinity }, { hostTimeMs: -1 }, { frameWidth: 0 }, { frameHeight: 1280.5 },
  { confidence: NaN }, { confidence: 1.1 }, { phase: "tracking", seedId: null, corners: square },
  { seedId: "" }, { seedId: "x".repeat(161) }, { phase: "other" },
  { phase: "lost", corners: square }, { phase: "idle", corners: square },
  { phase: "tracking", seedId: "a", corners: [square[0], square[2], square[1], square[3]] },
])("malformed event %# cannot become a frame anchor or visible target", patch => {
  const { controller } = harness();
  expect(parseTargetTrackingEvent({ ...event(1, 100), ...patch })).toBeNull();
  expect(controller.receive({ nativeEvent: { ...event(1, 100), ...patch } })).toEqual({ frame: null, command: null, observation: null });
});

test("a first manual tap binds to the actual latest frame despite unrelated clock origins", () => {
  const { controller, at } = harness();
  controller.receive(event(70, 10_000_000));
  at(100); controller.receive(event(71, 10_000_100));
  const command = controller.seed(square, size)!;
  expect(command.frameId).toBe(71);
  expect(controller.getSnapshot()).toMatchObject({ frame: { frameId: 71 }, command, observation: null });
  expect(command.corners).not.toBe(square);
});

test("a 24-second camera-motion stream moves the outline without mutating or reseeding the locked configuration", () => {
  const { controller, at } = harness();
  controller.receive(event(1, 10_000));
  const locked = square.map(p => ({ ...p })) as unknown as TargetQuad;
  const original = JSON.stringify(locked);
  const command = controller.seed(locked, size, 1)!;
  for (let index = 1; index <= 240; index += 1) {
    at(index * 100);
    const corners = square.map(p => ({ x: p.x + .1 * index / 240, y: p.y })) as unknown as TargetQuad;
    const snapshot = controller.receive(tracking(index + 1, 10_000 + index * 100, command.id, corners));
    expect(snapshot.command).toBe(command);
    expect(snapshot.observation?.corners).toEqual(corners);
  }
  expect(controller.getSnapshot().observation!.corners![0].x).toBeCloseTo(.3);
  expect(JSON.stringify(locked)).toBe(original);
  expect(command.corners).toEqual(square);
});

test("a manual edit stays attached to its explicit old image rather than being retagged to the latest frame", () => {
  const { controller, at } = harness();
  controller.receive(event(10, 1000));
  at(100); controller.receive(event(11, 1100));
  at(200); controller.receive(event(12, 1200));
  const command = controller.seed(square, size, 10)!;
  expect(command.frameId).toBe(10);
  expect(controller.getSnapshot().frame!.frameId).toBe(12);
  expect(controller.seed(square, size, 9)).toBeNull();
  expect(controller.getSnapshot().command).toBeNull();
});

test("late events from a superseded manual seed provide frame metadata but cannot restore old corners", () => {
  const { controller, at } = harness();
  controller.receive(event(1, 1000));
  const first = controller.seed(square, size)!;
  at(100); controller.receive(tracking(2, 1100, first.id));
  const edited = [{ x: .25, y: .25 }, ...square.slice(1)] as unknown as TargetQuad;
  const second = controller.seed(edited, size, 2)!;
  expect(second.id).not.toBe(first.id);
  at(200); controller.receive(tracking(3, 1200, first.id));
  expect(controller.getSnapshot()).toMatchObject({ frame: { frameId: 3 }, command: second, observation: null });
  at(300); controller.receive(tracking(4, 1300, second.id, edited));
  expect(controller.getSnapshot().observation!.corners).toEqual(edited);
});

test("choose-again clears visual authority and cannot be undone by a delayed prior seed", () => {
  const { controller, at } = harness();
  controller.receive(event(1, 1000));
  const first = controller.seed(square, size)!;
  controller.clear();
  at(100); controller.receive(tracking(2, 1100, first.id));
  expect(controller.getSnapshot()).toMatchObject({ command: null, observation: null, frame: { frameId: 2 } });
  const second = controller.seed(square, size)!;
  expect(second.id).not.toBe(first.id);
  expect(second.frameId).toBe(2);
});

test("receipt timeout removes stale geometry and refuses to seed from a paused stream", () => {
  const { controller, at } = harness();
  controller.receive(event(1, 2_000_000));
  const command = controller.seed(square, size)!;
  at(100); controller.receive(tracking(2, 2_000_100, command.id));
  at(100 + TARGET_TRACKING_TTL_MS);
  expect(controller.expire().observation).not.toBeNull();
  at(101 + TARGET_TRACKING_TTL_MS);
  expect(controller.expire()).toMatchObject({ frame: null, command, observation: null });
  expect(controller.seed(square, size, 2)).toBeNull();
  expect(controller.getSnapshot().command).toBeNull();
});

test("native host-time gaps expire old anchors even when bridge deliveries arrive together", () => {
  const { controller, at } = harness();
  controller.receive(event(1, 1000));
  const command = controller.seed(square, size)!;
  at(1); controller.receive(tracking(2, 1100, command.id));
  at(2); controller.receive(event(3, 1900));
  expect(controller.getSnapshot().observation).toBeNull();
  expect(controller.seed(square, size, 2)).toBeNull();
});

test("explicit Lock can nominate the corrected current boundary after loss while stale drag coordinates cannot be retagged", () => {
  const { controller, at } = harness();
  controller.receive(event(1, 1000));
  const initial = controller.seed(square, size, 1)!;
  at(100); controller.receive(event(2, 1100, { seedId: initial.id, phase: "lost" }));
  at(900); controller.receive(event(3, 1900, { seedId: initial.id, phase: "lost" }));
  const corrected = [{ x: .25, y: .25 }, ...square.slice(1)] as unknown as TargetQuad;
  // Moving a single corner cannot establish where the other old corners are now.
  expect(controller.seed(corrected, size, 1)).toBeNull();
  expect(controller.getSnapshot().command).toBeNull();
  // The existing Lock action explicitly confirms ALL corners in the current view.
  // Its caller deliberately makes a new nomination instead of retrying the old frame.
  const confirmedNow = controller.seed(corrected, size)!;
  expect(confirmedNow.frameId).toBe(3);
  expect(confirmedNow.id).not.toBe(initial.id);
  at(1000); controller.receive(tracking(4, 2000, confirmedNow.id, corrected));
  expect(controller.getSnapshot()).toMatchObject({ command: confirmedNow, observation: { phase: "tracking", corners: corrected } });
});

test("frame metadata remains bounded even if samples arrive faster than the intended native cadence", () => {
  const { controller, at } = harness();
  for (let id = 1; id <= TARGET_TRACKING_FRAME_LIMIT + 3; id += 1) {
    at(id * 10); controller.receive(event(id, 1000 + id * 10));
  }
  expect(controller.seed(square, size, 3)).toBeNull();
  expect(controller.seed(square, size, 4)?.frameId).toBe(4);
});

test("duplicates, backwards host clocks and older frame IDs cannot replace the latest geometry", () => {
  const { controller } = harness();
  controller.receive(event(10, 1000));
  const command = controller.seed(square, size)!;
  const accepted = controller.receive(tracking(11, 1100, command.id));
  expect(controller.receive(tracking(11, 1200, command.id))).toBe(accepted);
  expect(controller.receive(tracking(12, 1050, command.id))).toBe(accepted);
  expect(controller.receive(tracking(9, 1300, command.id))).toBe(accepted);
  expect(controller.receive(tracking(12, 1100, command.id))).toBe(accepted);
});

test("camera reset permits a new frame sequence without restoring the previous session's seed", () => {
  const { controller } = harness();
  controller.receive(event(200, 20000));
  const old = controller.seed(square, size)!;
  controller.reset();
  controller.receive(event(1, 100));
  const next = controller.seed(square, size)!;
  expect(next.id).not.toBe(old.id);
  expect(next.frameId).toBe(1);
  controller.receive(tracking(2, 200, old.id));
  expect(controller.getSnapshot().observation).toBeNull();
});

test("format changes invalidate active geometry and mismatched dimensions cannot silently create a new seed", () => {
  const { controller } = harness();
  controller.receive(event(1, 1000));
  const first = controller.seed(square, size)!;
  controller.receive({ ...tracking(2, 1100, first.id), frameWidth: 1280, frameHeight: 720 });
  expect(controller.getSnapshot()).toMatchObject({ frame: { frameWidth: 1280, frameHeight: 720 }, command: null, observation: null });
  expect(controller.seed(square, size, 2)).toBeNull();
  expect(controller.seed(square, { width: 1280, height: 720 }, 2)).not.toBeNull();
});

test("matching lost events expose no polygon; a later genuine tracking event can recover the same seed", () => {
  const { controller } = harness();
  controller.receive(event(1, 1000));
  const command = controller.seed(square, size)!;
  controller.receive(tracking(2, 1100, command.id));
  controller.receive(event(3, 1200, { seedId: command.id, phase: "lost" }));
  expect(controller.getSnapshot().observation).toMatchObject({ phase: "lost", corners: null });
  controller.receive(tracking(4, 1300, command.id));
  expect(controller.getSnapshot()).toMatchObject({ command, observation: { phase: "tracking", corners: square } });
});

test("manual corner edits follow a known perspective transform while preserving the stable native seed", () => {
  const project = ({ x, y }: { x: number; y: number }) => ({ x: x / (1 + .5 * y), y: y / (1 + .5 * y) });
  const observed = square.map(project) as unknown as TargetQuad;
  const manual = [{ x: .15, y: .15 }, ...square.slice(1)] as unknown as TargetQuad;
  const before = JSON.stringify({ square, observed, manual });
  const warped = reprojectTargetQuad(manual, square, observed)!;
  manual.map(project).forEach((expected, index) => {
    expect(warped[index].x).toBeCloseTo(expected.x, 10);
    expect(warped[index].y).toBeCloseTo(expected.y, 10);
  });
  expect(warped[0]).not.toEqual(observed[0]);
  expect(JSON.stringify({ square, observed, manual })).toBe(before);
  const { controller } = harness();
  controller.receive(event(1, 1000));
  const initial = controller.seed(square, size, 1)!;
  controller.receive(tracking(2, 1100, initial.id, observed));
  expect(controller.getSnapshot().command).toBe(initial);
  // The gesture ends: one new command binds the edited geometry to its tracked frame.
  const released = controller.seed(warped, size, 2)!;
  expect(released.id).not.toBe(initial.id);
  expect(released.frameId).toBe(2);
  expect(released.corners).toEqual(warped);
});

test("failed projective transforms are rejected without clamping or fabricating a target", () => {
  const small: TargetQuad = [{ x: .1, y: .1 }, { x: .3, y: .1 }, { x: .3, y: .3 }, { x: .1, y: .3 }];
  const shifted = small.map(p => ({ x: p.x + .6, y: p.y + .6 })) as unknown as TargetQuad;
  expect(reprojectTargetQuad(square, small, shifted)).toBeNull();
  expect(reprojectTargetQuad(square, square, [square[0], square[0], square[2], square[3]])).toBeNull();
  expect(reprojectTargetQuad([{ x: NaN, y: .2 }, ...square.slice(1)] as unknown as TargetQuad, square, square)).toBeNull();
});
