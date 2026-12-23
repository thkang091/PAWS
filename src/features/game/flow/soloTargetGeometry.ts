/** Upright recorded-video coordinates. The origin is top-left, before preview mirroring. */
export type TargetPoint = { x: number; y: number };
export type TargetSize = { width: number; height: number };
export type TargetQuad = readonly [TargetPoint, TargetPoint, TargetPoint, TargetPoint];
export type SoloTargetRegion = {
  corners: TargetQuad;
  frameWidth: number;
  frameHeight: number;
  coordinateSpace: "video-top-left";
  method: "manual" | "vision-rectangle" | "mat-outline";
  confirmed: true;
};
type TargetScanCandidates = {
  frameWidth: number;
  frameHeight: number;
  timestampMs: number;
  candidates: { corners: TargetQuad; confidence: number }[];
  selectedIndex: number | null;
};
export type LegacyTargetScanResult = TargetScanCandidates & {
  version: 1;
  source: "apple-vision-rectangles-v1";
};
export type LiveTargetScanResult = TargetScanCandidates & {
  version: 2;
  source: "apple-vision-live-rectangles-v2";
  requestId: string;
  frameId: number;
  hostTimeMs: number;
};
export type TargetScanResult = LegacyTargetScanResult | LiveTargetScanResult;

/** The tap belongs to this exact live frame in full-image, top-left coordinates. */
export type LiveTargetScanRequest = {
  requestId: string;
  frameId: number;
  tap: TargetPoint;
};

const finite = (n: number) => Number.isFinite(n);
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const validRequestId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 160;
const validFrameId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export const validTargetSize = (size: TargetSize | null | undefined): size is TargetSize =>
  !!size && finite(size.width) && finite(size.height) && size.width > 0 && size.height > 0;
const cross = (a: TargetPoint, b: TargetPoint, c: TargetPoint) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

export function targetPolygonArea(points: readonly TargetPoint[]): number {
  return Math.abs(points.reduce((sum, p, i) => {
    const next = points[(i + 1) % points.length];
    return sum + p.x * next.y - next.x * p.y;
  }, 0)) / 2;
}

export function isValidTargetQuad(points: readonly TargetPoint[]): points is TargetQuad {
  if (!Array.isArray(points) || points.length !== 4 || points.some(p => !p || typeof p !== "object" || !finite(p.x) || !finite(p.y) ||
    p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) return false;
  const turns = points.map((p, i) => cross(p, points[(i + 1) % 4], points[(i + 2) % 4]));
  if (!turns.every(n => n > 1e-6) && !turns.every(n => n < -1e-6)) return false;
  if (points.some((p, i) => Math.hypot(p.x - points[(i + 1) % 4].x, p.y - points[(i + 1) % 4].y) < 0.02)) return false;
  return targetPolygonArea(points) >= 0.0025;
}

/** Includes the edge. A caller may separately require clearance from the edge. */
export function pointInTargetPolygon(point: TargetPoint, polygon: readonly TargetPoint[]): boolean {
  if (!finite(point.x) || !finite(point.y) || !isValidTargetQuad(polygon)) return false;
  const turns = polygon.map((p, i) => cross(p, polygon[(i + 1) % 4], point));
  return turns.every(n => n >= -1e-9) || turns.every(n => n <= 1e-9);
}

/** Centered aspect-fill, matching AVCaptureVideoPreviewLayer.resizeAspectFill. */
function dimensions(frame: TargetSize, viewport: TargetSize) {
  if (!validTargetSize(frame) || !validTargetSize(viewport)) throw new Error("Camera dimensions are not ready.");
  const scale = Math.max(viewport.width / frame.width, viewport.height / frame.height);
  const width = frame.width * scale, height = frame.height * scale;
  return { width, height, cropX: (width - viewport.width) / 2, cropY: (height - viewport.height) / 2 };
}

/** Input and output are normalized to their respective full image or viewport. */
export function imageToTargetViewport(point: TargetPoint, frame: TargetSize, viewport: TargetSize, mirrored = false): TargetPoint {
  const d = dimensions(frame, viewport);
  return { x: ((mirrored ? 1 - point.x : point.x) * d.width - d.cropX) / viewport.width,
    y: (point.y * d.height - d.cropY) / viewport.height };
}

export function targetViewportToImage(point: TargetPoint, frame: TargetSize, viewport: TargetSize, mirrored = false): TargetPoint {
  const d = dimensions(frame, viewport);
  const x = (point.x * viewport.width + d.cropX) / d.width;
  return { x: mirrored ? 1 - x : x, y: (point.y * viewport.height + d.cropY) / d.height };
}

/** A visible draft guide, never a claim that an object boundary was detected. */
export function manualTargetAt(tap: TargetPoint, frame: TargetSize, viewport: TargetSize, mirrored = false): TargetQuad {
  if (!finite(tap.x) || !finite(tap.y)) throw new Error("Invalid target tap.");
  const width = 0.42, height = 0.25;
  const x = Math.max(0.03, Math.min(0.97 - width, tap.x - width / 2));
  const y = Math.max(0.03, Math.min(0.97 - height, tap.y - height / 2));
  const points = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
    .map(p => targetViewportToImage(p, frame, viewport, mirrored));
  return (mirrored ? [points[1], points[0], points[3], points[2]] : points) as unknown as TargetQuad;
}

export function moveTargetCorner(corners: TargetQuad, index: number, next: TargetPoint): TargetQuad {
  if (!Number.isInteger(index) || index < 0 || index > 3 || !finite(next.x) || !finite(next.y)) return corners;
  const candidate = corners.map((p, i) => i === index ? { x: clamp(next.x), y: clamp(next.y) } : p);
  return isValidTargetQuad(candidate) ? candidate : corners;
}

/** Validate native bridge data before drawing or persisting it. */
export function validTargetScanResult(value: unknown): value is TargetScanResult {
  if (!value || typeof value !== "object") return false;
  const v = value as TargetScanResult;
  const validSource = (v.version === 1 && v.source === "apple-vision-rectangles-v1") ||
    (v.version === 2 && v.source === "apple-vision-live-rectangles-v2" &&
      validRequestId(v.requestId) && validFrameId(v.frameId) && finite(v.hostTimeMs) && v.hostTimeMs >= 0);
  return validSource && validTargetSize({ width: v.frameWidth, height: v.frameHeight }) &&
    finite(v.timestampMs) && v.timestampMs >= 0 && Array.isArray(v.candidates) && v.candidates.length <= 12 &&
    v.candidates.every(c => !!c && Array.isArray(c.corners) && isValidTargetQuad(c.corners) && finite(c.confidence) && c.confidence >= 0 && c.confidence <= 1) &&
    (v.selectedIndex === null || (Number.isInteger(v.selectedIndex) && v.selectedIndex >= 0 && v.selectedIndex < v.candidates.length));
}

/** A stale frame must be rejected by native code, never silently replaced by the latest frame. */
export function validLiveTargetScanRequest(value: unknown): value is LiveTargetScanRequest {
  if (!value || typeof value !== "object") return false;
  const v = value as LiveTargetScanRequest;
  return validRequestId(v.requestId) && validFrameId(v.frameId) &&
    !!v.tap && typeof v.tap === "object" && finite(v.tap.x) && finite(v.tap.y) &&
    v.tap.x >= 0 && v.tap.x <= 1 && v.tap.y >= 0 && v.tap.y <= 1;
}
