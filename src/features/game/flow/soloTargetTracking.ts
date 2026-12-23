import { isValidTargetQuad, type TargetPoint, type TargetQuad, type TargetSize } from "./soloTargetGeometry";

export const TARGET_TRACKING_TTL_MS = 750;
export const TARGET_TRACKING_FRAME_LIMIT = 8;
export type TargetFrame = Readonly<{ frameId: number; hostTimeMs: number; frameWidth: number; frameHeight: number }>;
export type TargetSeed = Readonly<{ id: string; frameId: number; corners: TargetQuad }>;
export type TargetEvent = TargetFrame & Readonly<{
  version: 1; seedId: string | null; phase: "idle" | "tracking" | "lost"; corners: TargetQuad | null; confidence: number;
}>;
export type TargetTrackingSnapshot = Readonly<{
  frame: TargetFrame | null; command: TargetSeed | null; observation: TargetEvent | null;
}>;
const EMPTY: TargetTrackingSnapshot = Object.freeze({ frame: null, command: null, observation: null });
const positiveInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const frameIdValid = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const nonnegative = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const copyQuad = (corners: TargetQuad): TargetQuad => Object.freeze(corners.map(point => Object.freeze({ x: point.x, y: point.y }))) as unknown as TargetQuad;
const receiptClock = () => globalThis.performance?.now?.() ?? Date.now();
let nextSeed = 0;

/** The target stream uses upright video coordinates, before preview mirroring. */
export function parseTargetTrackingEvent(input: unknown): TargetEvent | null {
  const value = object(input) && "nativeEvent" in input ? input.nativeEvent : input;
  if (!object(value) || value.version !== 1 || !frameIdValid(value.frameId) || !nonnegative(value.hostTimeMs) ||
      !positiveInteger(value.frameWidth) || !positiveInteger(value.frameHeight) ||
      typeof value.confidence !== "number" || !Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1 ||
      !(value.seedId === null || typeof value.seedId === "string" && value.seedId.length > 0 && value.seedId.length <= 160) ||
      !["idle", "tracking", "lost"].includes(value.phase as string)) return null;
  const phase = value.phase as TargetEvent["phase"];
  if (phase === "tracking" ? value.seedId === null || !Array.isArray(value.corners) || !isValidTargetQuad(value.corners)
    : value.corners !== null) return null;
  return Object.freeze({ version: 1, seedId: value.seedId as string | null, frameId: value.frameId, hostTimeMs: value.hostTimeMs,
    frameWidth: value.frameWidth, frameHeight: value.frameHeight, phase, confidence: value.confidence,
    corners: phase === "tracking" ? copyQuad(value.corners as TargetQuad) : null });
}

type RecentFrame = { frame: TargetFrame; receivedAt: number };
/** Keeps only visual tracking state. It cannot confirm a target or modify a saved game configuration. */
export function createSoloTargetTracking(options: { now?: () => number } = {}) {
  const now = options.now ?? receiptClock;
  let snapshot = EMPTY;
  let frames: RecentFrame[] = [];
  let latestFrame: TargetFrame | null = null;
  let observationReceivedAt: number | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: TargetTrackingSnapshot) => {
    if (next.frame === snapshot.frame && next.command === snapshot.command && next.observation === snapshot.observation) return;
    snapshot = Object.freeze(next);
    listeners.forEach(listener => listener());
  };
  const fresh = (frame: TargetFrame, receivedAt: number, receiptNow: number) =>
    Number.isFinite(receiptNow) && receiptNow >= receivedAt && receiptNow - receivedAt <= TARGET_TRACKING_TTL_MS &&
    !!latestFrame && latestFrame.hostTimeMs >= frame.hostTimeMs && latestFrame.hostTimeMs - frame.hostTimeMs <= TARGET_TRACKING_TTL_MS;
  const expire = () => {
    const receiptNow = now();
    frames = frames.filter(entry => fresh(entry.frame, entry.receivedAt, receiptNow));
    const frame = frames.at(-1)?.frame ?? null;
    const observation = snapshot.observation && observationReceivedAt !== null && fresh(snapshot.observation, observationReceivedAt, receiptNow)
      ? snapshot.observation : null;
    if (!observation) observationReceivedAt = null;
    publish({ ...snapshot, frame, observation });
    return snapshot;
  };
  const clear = () => {
    observationReceivedAt = null;
    publish({ ...snapshot, command: null, observation: null });
    expire();
  };
  const reset = () => {
    frames = []; latestFrame = null; observationReceivedAt = null;
    publish(EMPTY);
  };
  const receive = (input: unknown) => {
    const event = parseTargetTrackingEvent(input);
    const receivedAt = now();
    if (!event || !Number.isFinite(receivedAt) || receivedAt < 0 || latestFrame &&
      (event.frameId <= latestFrame.frameId || event.hostTimeMs <= latestFrame.hostTimeMs)) return snapshot;
    const frame: TargetFrame = Object.freeze({ frameId: event.frameId, hostTimeMs: event.hostTimeMs,
      frameWidth: event.frameWidth, frameHeight: event.frameHeight });
    // A format change invalidates the old target, even if a caller forgot to reset its session.
    if (latestFrame && (frame.frameWidth !== latestFrame.frameWidth || frame.frameHeight !== latestFrame.frameHeight)) {
      frames = []; observationReceivedAt = null;
      snapshot = Object.freeze({ ...snapshot, command: null, observation: null });
    }
    latestFrame = frame;
    frames.push({ frame, receivedAt });
    frames = frames.filter(entry => fresh(entry.frame, entry.receivedAt, receivedAt)).slice(-TARGET_TRACKING_FRAME_LIMIT);
    let observation = snapshot.observation;
    if (snapshot.command && event.seedId === snapshot.command.id && event.frameId >= snapshot.command.frameId) {
      observation = event;
      observationReceivedAt = receivedAt;
    } else if (observation && (observationReceivedAt === null || !fresh(observation, observationReceivedAt, receivedAt))) {
      observation = null; observationReceivedAt = null;
    }
    publish({ frame, command: snapshot.command, observation });
    return snapshot;
  };
  const seed = (corners: TargetQuad, size: TargetSize, frameId?: number): TargetSeed | null => {
    expire();
    const entry = frameId === undefined ? frames.at(-1) : frames.find(item => item.frame.frameId === frameId);
    if (!Array.isArray(corners) || !isValidTargetQuad(corners) || !size || !positiveInteger(size.width) || !positiveInteger(size.height) ||
        frameId !== undefined && !frameIdValid(frameId) || !entry || entry.frame.frameWidth !== size.width || entry.frame.frameHeight !== size.height) {
      // A rejected manual edit must not allow the previous command to overwrite that edit.
      clear();
      return null;
    }
    const command = Object.freeze({ id: `target-${++nextSeed}`, frameId: entry.frame.frameId, corners: copyQuad(corners) });
    observationReceivedAt = null;
    publish({ ...snapshot, command, observation: null });
    return command;
  };
  return { getSnapshot: () => snapshot, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    receive, seed, clear, reset, expire };
}

/** Carries manual edits through the native track's perspective motion without issuing a new seed on each drag frame. */
export function reprojectTargetQuad(points: TargetQuad, from: TargetQuad, to: TargetQuad): TargetQuad | null {
  if (!isValidTargetQuad(points)) return null;
  const transformed = reprojectTargetPoints(points, from, to);
  // Never clamp a failed projection into a plausible-looking boundary.
  return transformed && isValidTargetQuad(transformed) ? copyQuad(transformed) : null;
}

/** Moves any points on the mat's plane, such as its outline, along with its four tracked corners. */
export function reprojectTargetPoints(points: readonly TargetPoint[], from: TargetQuad, to: TargetQuad): TargetPoint[] | null {
  if (!isValidTargetQuad(from) || !isValidTargetQuad(to)) return null;
  const rows: number[][] = [];
  from.forEach(({ x, y }, index) => {
    const { x: u, y: v } = to[index];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  // Partial-pivot Gaussian elimination for the eight free homography coefficients.
  for (let column = 0; column < 8; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < 8; row += 1) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    if (!Number.isFinite(rows[pivot][column]) || Math.abs(rows[pivot][column]) < 1e-10) return null;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    const divisor = rows[column][column];
    for (let index = column; index <= 8; index += 1) rows[column][index] /= divisor;
    for (let row = 0; row < 8; row += 1) if (row !== column) {
      const multiplier = rows[row][column];
      for (let index = column; index <= 8; index += 1) rows[row][index] -= multiplier * rows[column][index];
    }
  }
  const h = rows.map(row => row[8]);
  if (h.some(value => !Number.isFinite(value))) return null;
  const transformed: TargetPoint[] = [];
  for (const { x, y } of points) {
    const denominator = h[6] * x + h[7] * y + 1;
    if (!Number.isFinite(denominator) || Math.abs(denominator) < 1e-9) return null;
    transformed.push({ x: (h[0] * x + h[1] * y + h[2]) / denominator, y: (h[3] * x + h[4] * y + h[5]) / denominator });
  }
  return transformed;
}
