import { isValidTargetQuad, validTargetSize, type TargetPoint, type TargetQuad, type TargetSize } from "./soloTargetGeometry";

/** Upright, unmirrored, normalized image coordinates. */
export type MatBox = Readonly<{ x: number; y: number; width: number; height: number }>;
/** The box is a screen region, so the camera applies it to its newest frame. */
export type MatScanRequest = Readonly<{ requestId: string; box: MatBox }>;
/** The native model only segments. Every decision about its mask is made and tested here. */
export type MatScanResult = Readonly<{
  version: 1; requestId: string; frameId: number; hostTimeMs: number; frameWidth: number; frameHeight: number;
  /** Row-major, most significant bit first, covering the whole frame. */
  maskSize: number; mask: string; score: number;
}>;
export type MatOutline = Readonly<{ corners: TargetQuad; outlines: readonly (readonly TargetPoint[])[] }>;

const MASK_SIZE = 256;
// Boxes well beyond the mat score below this on the recorded mat scenes.
const MIN_SCORE = 0.65;
const MIN_INSIDE = 0.85;
const BOX_MARGIN = 0.1;
const MIN_PART = 0.1;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export function validMatBox(box: unknown): box is MatBox {
  if (!box || typeof box !== "object") return false;
  const { x, y, width, height } = box as MatBox;
  return [x, y, width, height].every(finite) && x >= 0 && y >= 0 && width >= 0.05 && height >= 0.05 &&
    x + width <= 1.000001 && y + height <= 1.000001;
}

export function validMatScanResult(value: unknown): value is MatScanResult {
  if (!value || typeof value !== "object") return false;
  const v = value as MatScanResult;
  return v.version === 1 && typeof v.requestId === "string" && v.requestId.length > 0 &&
    Number.isSafeInteger(v.frameId) && v.frameId >= 0 && finite(v.hostTimeMs) && v.hostTimeMs >= 0 &&
    validTargetSize({ width: v.frameWidth, height: v.frameHeight }) && v.maskSize === MASK_SIZE &&
    typeof v.mask === "string" && v.mask.length === Math.ceil(MASK_SIZE * MASK_SIZE / 8 / 3) * 4 && finite(v.score);
}

export const boxQuad = ({ x, y, width, height }: MatBox): TargetQuad =>
  [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decodeMask(mask: string): Uint8Array {
  const cells = new Uint8Array(MASK_SIZE * MASK_SIZE);
  let cell = 0;
  for (let i = 0; i < mask.length && mask[i] !== "="; i += 1) {
    const value = BASE64.indexOf(mask[i]);
    if (value < 0) return new Uint8Array(cells.length);
    for (let bit = 5; bit >= 0 && cell < cells.length; bit -= 1) cells[cell++] = (value >> bit) & 1;
  }
  return cells;
}

/** Labels 4-connected parts from 1 upwards. A dog lying across a mat can split it. */
function labelParts(cells: Uint8Array) {
  const labels = new Int32Array(cells.length), sizes = [0], stack: number[] = [];
  for (let start = 0; start < cells.length; start += 1) {
    if (!cells[start] || labels[start]) continue;
    const label = sizes.length;
    let size = 0;
    labels[start] = label; stack.push(start);
    while (stack.length) {
      const at = stack.pop()!, x = at % MASK_SIZE;
      size += 1;
      for (const next of [x > 0 ? at - 1 : -1, x < MASK_SIZE - 1 ? at + 1 : -1, at - MASK_SIZE, at + MASK_SIZE]) {
        if (next >= 0 && next < cells.length && cells[next] && !labels[next]) { labels[next] = label; stack.push(next); }
      }
    }
    sizes.push(size);
  }
  return { labels, sizes };
}

/** Walks the pixel edges around one part, clockwise from its first cell. */
function traceEdge(labels: Int32Array, label: number): TargetPoint[] {
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < MASK_SIZE && y < MASK_SIZE && labels[y * MASK_SIZE + x] === label;
  const first = labels.indexOf(label);
  const startX = first % MASK_SIZE, startY = Math.floor(first / MASK_SIZE);
  const steps = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  // The cell ahead on each side of the walking direction: [left, right] of the edge.
  const ahead = [[[0, -1], [0, 0]], [[0, 0], [-1, 0]], [[-1, 0], [-1, -1]], [[-1, -1], [0, -1]]];
  const points: TargetPoint[] = [];
  let x = startX, y = startY, direction = 0;
  for (let guard = 0; guard < 4 * MASK_SIZE * MASK_SIZE; guard += 1) {
    points.push({ x: x / MASK_SIZE, y: y / MASK_SIZE });
    x += steps[direction][0]; y += steps[direction][1];
    if (x === startX && y === startY) break;
    const [left, right] = ahead[direction];
    if (!has(x + right[0], y + right[1])) direction = (direction + 1) % 4;
    else if (has(x + left[0], y + left[1])) direction = (direction + 3) % 4;
  }
  return points;
}

function simplify(points: readonly TargetPoint[], tolerance: number): TargetPoint[] {
  if (points.length < 4) return [...points];
  const keep = new Uint8Array(points.length);
  // Split the closed ring at its first point and the point farthest from it.
  let far = 0;
  points.forEach((p, i) => { if (Math.hypot(p.x - points[0].x, p.y - points[0].y) > Math.hypot(points[far].x - points[0].x, points[far].y - points[0].y)) far = i; });
  keep[0] = 1; keep[far] = 1;
  const ranges: [number, number][] = [[0, far], [far, points.length]];
  while (ranges.length) {
    const [from, to] = ranges.pop()!;
    const a = points[from], b = points[to % points.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
    let worst = tolerance, index = -1;
    for (let i = from + 1; i < to; i += 1) {
      const distance = Math.abs((b.x - a.x) * (points[i].y - a.y) - (b.y - a.y) * (points[i].x - a.x)) / length;
      if (distance > worst) { worst = distance; index = i; }
    }
    if (index > 0) { keep[index] = 1; ranges.push([from, index], [index, to]); }
  }
  return points.filter((_, i) => keep[i]);
}

const turn = (a: TargetPoint, b: TargetPoint, c: TargetPoint) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Clockwise on screen (y grows downward). */
function convexHull(points: readonly TargetPoint[]): TargetPoint[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: readonly TargetPoint[]) => {
    const chain: TargetPoint[] = [];
    for (const p of list) {
      while (chain.length > 1 && turn(chain[chain.length - 2], chain[chain.length - 1], p) <= 0) chain.pop();
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** The largest four-cornered area between hull points; the hull is short after simplifying. */
function hullQuad(hull: readonly TargetPoint[]): TargetPoint[] | null {
  let points = [...hull];
  // Bounds the search below: drop the points that shape the hull least.
  while (points.length > 24) {
    const cost = points.map((p, i) => Math.abs(turn(points[(i + points.length - 1) % points.length], p, points[(i + 1) % points.length])));
    const least = cost.indexOf(Math.min(...cost));
    points = points.filter((_, i) => i !== least);
  }
  let best = 0, quad: TargetPoint[] | null = null;
  for (let a = 0; a < points.length - 3; a += 1) for (let c = a + 2; c < points.length - 1; c += 1) {
    let b = a + 1, d = c + 1;
    for (let i = a + 1; i < c; i += 1) if (Math.abs(turn(points[a], points[i], points[c])) > Math.abs(turn(points[a], points[b], points[c]))) b = i;
    for (let i = c + 1; i < points.length; i += 1) if (Math.abs(turn(points[a], points[i], points[c])) > Math.abs(turn(points[a], points[d], points[c]))) d = i;
    const area = Math.abs(turn(points[a], points[b], points[c])) + Math.abs(turn(points[a], points[d], points[c]));
    if (area > best) { best = area; quad = [points[a], points[b], points[c], points[d]]; }
  }
  return quad;
}

/** Null keeps the player's own box; an uncertain outline is never shown as the mat. */
export function matOutlineFromScan(scan: MatScanResult, box: MatBox): MatOutline | null {
  if (!validMatScanResult(scan) || !validMatBox(box) || scan.score < MIN_SCORE) return null;
  const { labels, sizes } = labelParts(decodeMask(scan.mask));
  const largest = Math.max(...sizes);
  if (largest === 0) return null;
  const kept = sizes.map((size, label) => ({ size, label })).filter(part => part.size >= largest * MIN_PART);
  const total = kept.reduce((sum, part) => sum + part.size, 0);
  const isKept = new Set(kept.map(part => part.label));
  const left = box.x - box.width * BOX_MARGIN, right = box.x + box.width * (1 + BOX_MARGIN);
  const top = box.y - box.height * BOX_MARGIN, bottom = box.y + box.height * (1 + BOX_MARGIN);
  let inside = 0;
  labels.forEach((label, i) => {
    if (!isKept.has(label)) return;
    const x = (i % MASK_SIZE + 0.5) / MASK_SIZE, y = (Math.floor(i / MASK_SIZE) + 0.5) / MASK_SIZE;
    if (x >= left && x <= right && y >= top && y <= bottom) inside += 1;
  });
  if (inside < total * MIN_INSIDE) return null;
  const edges = kept.map(part => traceEdge(labels, part.label));
  const quad = hullQuad(simplify(convexHull(edges.flat()), 0.004));
  if (!quad) return null;
  const start = quad.reduce((best, p, i) => p.x + p.y < quad[best].x + quad[best].y ? i : best, 0);
  const corners = [...quad.slice(start), ...quad.slice(0, start)];
  if (!isValidTargetQuad(corners)) return null;
  return { corners, outlines: edges.map(edge => simplify(edge, 0.004)).filter(edge => edge.length > 2) };
}

/** The box around an outline, so a new drag starts from where the mat is now. */
export function boxAround(corners: TargetQuad, padding = 0.05): MatBox {
  const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const x = Math.max(0, Math.min(...xs) - w * padding), y = Math.max(0, Math.min(...ys) - h * padding);
  return { x, y, width: Math.min(1, Math.max(...xs) + w * padding) - x, height: Math.min(1, Math.max(...ys) + h * padding) - y };
}

export type BoxHandle = "move" | "tl" | "tr" | "br" | "bl";
/** Moves or resizes a box within the limits it may cover, all in one coordinate space. */
export function dragMatBox(box: MatBox, handle: BoxHandle, dx: number, dy: number, limits: MatBox, minimum: TargetSize): MatBox {
  const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
  const farX = limits.x + limits.width, farY = limits.y + limits.height;
  if (handle === "move") return { ...box, x: clamp(box.x + dx, limits.x, farX - box.width), y: clamp(box.y + dy, limits.y, farY - box.height) };
  let x0 = box.x, y0 = box.y, x1 = box.x + box.width, y1 = box.y + box.height;
  if (handle === "tl" || handle === "bl") x0 = clamp(x0 + dx, limits.x, x1 - minimum.width);
  else x1 = clamp(x1 + dx, x0 + minimum.width, farX);
  if (handle === "tl" || handle === "tr") y0 = clamp(y0 + dy, limits.y, y1 - minimum.height);
  else y1 = clamp(y1 + dy, y0 + minimum.height, farY);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
