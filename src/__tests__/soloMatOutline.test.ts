import { boxAround, boxQuad, dragMatBox, matOutlineFromScan, validMatBox, validMatScanResult, type MatBox, type MatScanResult } from "@/features/game/flow/soloMatOutline";
import { isValidTargetQuad, type TargetPoint, type TargetQuad } from "@/features/game/flow/soloTargetGeometry";
import { reprojectTargetPoints } from "@/features/game/flow/soloTargetTracking";
// Real EdgeTAM masks of frames in docs/qa/mat-tracking-2026-11-15, run on a computer rather than an iPhone.
import recorded from "./fixtures/matOutlineMasks.json";

const SIZE = 256;
const inside = (p: TargetPoint, polygon: readonly TargetPoint[]) => polygon.reduce((odd, a, i) => {
  const b = polygon[(i + polygon.length - 1) % polygon.length];
  return (a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x ? !odd : odd;
}, false);
const overlap = (a: readonly TargetPoint[], b: readonly TargetPoint[]) => {
  let both = 0, either = 0;
  for (let y = 0; y < 200; y += 1) for (let x = 0; x < 200; x += 1) {
    const p = { x: (x + 0.5) / 200, y: (y + 0.5) / 200 }, s = inside(p, a), t = inside(p, b);
    both += Number(s && t); either += Number(s || t);
  }
  return both / either;
};
const scan = (mask: string, score = 0.9, extra: Partial<MatScanResult> = {}): MatScanResult =>
  ({ version: 1, requestId: "scan-1", frameId: 3, hostTimeMs: 100, frameWidth: 720, frameHeight: 1280, maskSize: SIZE, mask, score, ...extra });
const draw = (filled: (x: number, y: number) => boolean) => {
  const bytes = new Uint8Array(SIZE * SIZE / 8);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) if (filled(x, y)) bytes[(y * SIZE + x) >> 3] |= 0x80 >> (x & 7);
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""));
};
const box: MatBox = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };
const find = (name: string) => {
  const item = recorded.find(entry => entry.name === name)!, [x0, y0, x1, y1] = item.box;
  return { item, result: matOutlineFromScan(scan(item.mask, item.score, { frameWidth: item.w, frameHeight: item.h }), { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }) };
};

test.each(["front-indoor-occlusion-18000-tight", "front-outdoor-retreat-500-shift", "front-flat-towel-2000-tight"])(
  "finds the labelled mat in %s although a dog covers part of it", name => {
    const { item, result } = find(name);
    expect(isValidTargetQuad(result!.corners)).toBe(true);
    expect(overlap(result!.corners, item.corners!.map(([x, y]) => ({ x, y })))).toBeGreaterThan(0.85);
  });
test("outlines an empty platform with one short path", () => {
  const { result } = find("empty-platform");
  expect(result!.outlines).toHaveLength(1);
  expect(result!.outlines[0].length).toBeLessThan(30);
});
test.each(["front-flat-towel-1000-wide", "none-4"])("keeps the player's box when the model is unsure: %s", name => {
  expect(find(name).result).toBeNull();
});
test("traces a rectangle to its exact corners, clockwise from the top left", () => {
  const result = matOutlineFromScan(scan(draw((x, y) => x >= 64 && x < 192 && y >= 80 && y < 160)), box)!;
  expect(result.corners).toEqual([{ x: 0.25, y: 0.3125 }, { x: 0.75, y: 0.3125 }, { x: 0.75, y: 0.625 }, { x: 0.25, y: 0.625 }]);
  expect(result.outlines[0]).toHaveLength(4);
});
test("joins a mat split by the dog and ignores specks", () => {
  const result = matOutlineFromScan(scan(draw((x, y) => y >= 80 && y < 160 && (x >= 64 && x < 110 || x >= 140 && x < 192) || x === 70 && y === 70)), box)!;
  expect(result.outlines).toHaveLength(2);
  expect(result.corners[0].x).toBeCloseTo(0.25);
  expect(result.corners[1].x).toBeCloseTo(0.75);
});
test("rounds a circular mat to four corners within it", () => {
  const result = matOutlineFromScan(scan(draw((x, y) => Math.hypot(x - 128, y - 128) < 60)), box)!;
  expect(isValidTargetQuad(result.corners)).toBe(true);
  expect(result.outlines[0].length).toBeGreaterThan(8);
});
test("rejects empty masks, low scores and objects reaching out of the box", () => {
  const good = draw((x, y) => x >= 64 && x < 192 && y >= 80 && y < 160);
  expect(matOutlineFromScan(scan(draw(() => false)), box)).toBeNull();
  expect(matOutlineFromScan(scan(good, 0.4), box)).toBeNull();
  expect(matOutlineFromScan(scan(good), { x: 0.2, y: 0.2, width: 0.2, height: 0.6 })).toBeNull();
});
test("rejects malformed native results", () => {
  const good = scan(draw(() => true));
  expect(validMatScanResult(good)).toBe(true);
  for (const bad of [null, { ...good, version: 2 }, { ...good, mask: "AAAA" }, { ...good, maskSize: 128 }, { ...good, score: NaN }, { ...good, frameId: -1 }]) {
    expect(validMatScanResult(bad)).toBe(false);
  }
});
test("moves and resizes a box without leaving its limits or collapsing", () => {
  const limits = { x: 10, y: 20, width: 300, height: 400 }, start = { x: 50, y: 60, width: 100, height: 100 }, minimum = { width: 72, height: 72 };
  expect(dragMatBox(start, "move", -500, 500, limits, minimum)).toEqual({ x: 10, y: 320, width: 100, height: 100 });
  expect(dragMatBox(start, "tl", 90, 90, limits, minimum)).toEqual({ x: 78, y: 88, width: 72, height: 72 });
  expect(dragMatBox(start, "br", 900, 20, limits, minimum)).toEqual({ x: 50, y: 60, width: 260, height: 120 });
});
test("a box can stand in for the outline and be rebuilt around tracked corners", () => {
  expect(isValidTargetQuad(boxQuad(box))).toBe(true);
  expect(validMatBox(boxAround(boxQuad(box)))).toBe(true);
  expect(validMatBox({ x: 0.8, y: 0, width: 0.4, height: 0.4 })).toBe(false);
});
test("carries outline points along with the tracked corners", () => {
  const from = boxQuad(box), to = from.map(p => ({ x: p.x + 0.1, y: p.y - 0.05 })) as unknown as TargetQuad;
  const [moved] = reprojectTargetPoints([{ x: 0.5, y: 0.4 }], from, to)!;
  expect(moved.x).toBeCloseTo(0.6); expect(moved.y).toBeCloseTo(0.35);
});
