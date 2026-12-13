import { imageToTargetViewport, isValidTargetQuad, manualTargetAt, moveTargetCorner,
  pointInTargetPolygon, targetPolygonArea, targetViewportToImage, validLiveTargetScanRequest, validTargetScanResult,
  type LegacyTargetScanResult, type LiveTargetScanRequest, type LiveTargetScanResult, type TargetQuad } from "../features/game/flow/soloTargetGeometry";

const square: TargetQuad = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }];
const frame = { width: 720, height: 1280 };
const viewport = { width: 390, height: 844 };

test.each([false, true])("aspect-fill round trip preserves recorded coordinates (mirrored=%s)", mirrored => {
  for (const point of square) {
    const display = imageToTargetViewport(point, frame, viewport, mirrored);
    const restored = targetViewportToImage(display, frame, viewport, mirrored);
    expect(restored.x).toBeCloseTo(point.x, 12);
    expect(restored.y).toBeCloseTo(point.y, 12);
  }
});

test("tall preview's left edge is inside the full image, not image x=0", () => {
  const left = targetViewportToImage({ x: 0, y: 0.5 }, frame, viewport);
  expect(left.x).toBeCloseTo(42.375 / 474.75);
  expect(left.y).toBe(0.5);
  expect(imageToTargetViewport({ x: 0, y: 0.5 }, frame, viewport).x).toBeLessThan(0);
});

test("landscape crop and front mirroring are inverse transforms", () => {
  const f = { width: 1280, height: 720 }, v = { width: 844, height: 390 };
  const p = targetViewportToImage({ x: 0.1, y: 0 }, f, v, true);
  expect(p.x).toBeCloseTo(0.9);
  expect(p.y).toBeCloseTo(42.375 / 474.75);
  expect(imageToTargetViewport(p, f, v, true).y).toBeCloseTo(0);
});

test("invalid or unknown camera dimensions are rejected rather than guessed", () => {
  expect(() => targetViewportToImage({ x: 0.5, y: 0.5 }, { width: 0, height: 0 }, viewport)).toThrow();
  expect(() => imageToTargetViewport(square[0], frame, { width: NaN, height: 100 })).toThrow();
});

test.each([false, true])("manual guide stays visible even for an edge tap (mirrored=%s)", mirrored => {
  const quad = manualTargetAt({ x: 0.99, y: 0.01 }, frame, viewport, mirrored);
  expect(isValidTargetQuad(quad)).toBe(true);
  for (const corner of quad) {
    const projected = imageToTargetViewport(corner, frame, viewport, mirrored);
    expect(projected.x).toBeGreaterThanOrEqual(0);
    expect(projected.x).toBeLessThanOrEqual(1);
    expect(projected.y).toBeGreaterThanOrEqual(0);
    expect(projected.y).toBeLessThanOrEqual(1);
  }
});

test("perspective quadrilateral rejects a point inside its bounding box but outside its actual edge", () => {
  const trapezoid: TargetQuad = [{ x: 0.4, y: 0.2 }, { x: 0.6, y: 0.2 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }];
  expect(pointInTargetPolygon({ x: 0.5, y: 0.5 }, trapezoid)).toBe(true);
  expect(pointInTargetPolygon({ x: 0.2, y: 0.25 }, trapezoid)).toBe(false);
  expect(pointInTargetPolygon(trapezoid[0], trapezoid)).toBe(true);
  expect(pointInTargetPolygon({ x: 0.5, y: 0.5 }, [...trapezoid].reverse())).toBe(true);
});

test("a moved corner cannot cross another edge or collapse the polygon", () => {
  expect(moveTargetCorner(square, 0, { x: 0.9, y: 0.9 })).toBe(square);
  expect(moveTargetCorner(square, 0, square[1])).toBe(square);
  expect(moveTargetCorner(square, -1, { x: 0.1, y: 0.1 })).toBe(square);
  expect(moveTargetCorner(square, 0, { x: NaN, y: 0.1 })).toBe(square);
  const changed = moveTargetCorner(square, 0, { x: -1, y: 0.15 });
  expect(changed[0]).toEqual({ x: 0, y: 0.15 });
  expect(isValidTargetQuad(changed)).toBe(true);
});

test("a narrow target is rejected before lock using the verifier's minimum edge", () => {
  const narrow: TargetQuad = [{ x: 0.2, y: 0.2 }, { x: 0.218, y: 0.2 }, { x: 0.218, y: 0.4 }, { x: 0.2, y: 0.4 }];
  expect(targetPolygonArea(narrow)).toBeGreaterThan(0.0025);
  expect(isValidTargetQuad(narrow)).toBe(false);
});

test.each([
  { points: [] }, { points: [null, null, null, null] },
  { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }] },
  { points: [{ x: 0.2, y: 0.2 }, { x: 0.21, y: 0.2 }, { x: 0.21, y: 0.21 }, { x: 0.2, y: 0.21 }] },
  { points: [{ x: NaN, y: 0 }, ...square.slice(1)] },
])("invalid native polygon %# fails closed", ({ points }) => {
  expect(isValidTargetQuad(points as unknown as TargetQuad)).toBe(false);
});

test("native scan envelope requires trustworthy dimensions, candidate shape, and in-range selected index", () => {
  const scan = { version: 1, source: "apple-vision-rectangles-v1", frameWidth: 720, frameHeight: 1280,
    timestampMs: 100, candidates: [{ corners: square, confidence: 0.8 }], selectedIndex: 0 };
  expect(validTargetScanResult(scan)).toBe(true);
  expect(validTargetScanResult({ ...scan, candidates: [], selectedIndex: null })).toBe(true);
  expect(validTargetScanResult({ ...scan, selectedIndex: 1 })).toBe(false);
  expect(validTargetScanResult({ ...scan, frameWidth: Infinity })).toBe(false);
  expect(validTargetScanResult({ ...scan, candidates: [{ corners: [null], confidence: 0.8 }] })).toBe(false);
  expect(validTargetScanResult({ ...scan, source: "demo" })).toBe(false);
  expect(targetPolygonArea(square)).toBeCloseTo(0.36);
});

describe("live Auto bridge contract", () => {
  const legacy: LegacyTargetScanResult = {
    version: 1, source: "apple-vision-rectangles-v1", frameWidth: 720, frameHeight: 1280,
    timestampMs: 100, candidates: [{ corners: square, confidence: 0.8 }], selectedIndex: 0,
  };
  const live: LiveTargetScanResult = {
    ...legacy, version: 2, source: "apple-vision-live-rectangles-v2",
    requestId: "auto-1", frameId: 123, hostTimeMs: 456.25,
  };
  const request: LiveTargetScanRequest = { requestId: "auto-1", frameId: 123, tap: { x: 0.5, y: 0.6 } };

  test("legacy video scans remain valid without live frame metadata", () => {
    expect(validTargetScanResult(legacy)).toBe(true);
    expect(validTargetScanResult({ ...legacy, candidates: [], selectedIndex: null })).toBe(true);
    expect(validTargetScanResult({ ...legacy, version: 2 })).toBe(false);
    expect(validTargetScanResult({ ...legacy, source: "apple-vision-live-rectangles-v2" })).toBe(false);
  });

  test("a live result binds selected and not-found outcomes to the requested frame", () => {
    expect(validTargetScanResult(live)).toBe(true);
    expect(validTargetScanResult({ ...live, frameId: 0, hostTimeMs: 0, timestampMs: 0 })).toBe(true);
    expect(validTargetScanResult({ ...live, candidates: [], selectedIndex: null })).toBe(true);
    // Native may return plausible candidates without a unique selection.
    expect(validTargetScanResult({ ...live, selectedIndex: null })).toBe(true);
    expect(validTargetScanResult({ ...live, candidates: [], selectedIndex: 0 })).toBe(false);
  });

  test.each([
    ["missing request ID", { requestId: undefined }],
    ["empty request ID", { requestId: "" }],
    ["oversize request ID", { requestId: "a".repeat(161) }],
    ["nonstring request ID", { requestId: 123 }],
    ["missing frame ID", { frameId: undefined }],
    ["negative frame ID", { frameId: -1 }],
    ["fractional frame ID", { frameId: 1.5 }],
    ["unsafe frame ID", { frameId: Number.MAX_SAFE_INTEGER + 1 }],
    ["string frame ID", { frameId: "123" }],
    ["missing native time", { hostTimeMs: undefined }],
    ["negative native time", { hostTimeMs: -1 }],
    ["nonfinite native time", { hostTimeMs: Infinity }],
    ["NaN native time", { hostTimeMs: NaN }],
    ["string native time", { hostTimeMs: "456" }],
    ["legacy source with live version", { source: "apple-vision-rectangles-v1" }],
    ["live source with legacy version", { version: 1 }],
    ["unknown source", { source: "demo" }],
    ["unknown version", { version: 3 }],
  ])("rejects %s before a result can seed tracking", (_label, change) => {
    expect(validTargetScanResult({ ...live, ...change })).toBe(false);
  });

  test("live results retain the same bounded candidate and geometry checks", () => {
    const candidates = Array.from({ length: 12 }, () => ({ corners: square, confidence: 1 }));
    expect(validTargetScanResult({ ...live, candidates, selectedIndex: 11 })).toBe(true);
    expect(validTargetScanResult({ ...live, candidates: [...candidates, candidates[0]] })).toBe(false);
    expect(validTargetScanResult({ ...live, selectedIndex: -1 })).toBe(false);
    expect(validTargetScanResult({ ...live, selectedIndex: 0.5 })).toBe(false);
    expect(validTargetScanResult({ ...live, frameHeight: 0 })).toBe(false);
    expect(validTargetScanResult({ ...live, timestampMs: -1 })).toBe(false);
    expect(validTargetScanResult({ ...live, candidates: [{ corners: square, confidence: 1.01 }] })).toBe(false);
    expect(validTargetScanResult({ ...live, candidates: [{ corners: [...square].reverse(), confidence: 0 }] })).toBe(true);
    expect(validTargetScanResult({ ...live, candidates: [{ corners: [{ x: -0.1, y: 0.2 }, ...square.slice(1)], confidence: 0.8 }] })).toBe(false);
  });

  test("live requests preserve exact frame identity and allow full-image edge taps", () => {
    expect(validLiveTargetScanRequest(request)).toBe(true);
    expect(validLiveTargetScanRequest({ ...request, frameId: 0, tap: { x: 0, y: 1 } })).toBe(true);
    expect(validLiveTargetScanRequest({ ...request, frameId: Number.MAX_SAFE_INTEGER, requestId: "a".repeat(160) })).toBe(true);
  });

  test.each([
    null, [], {}, { ...request, requestId: "" }, { ...request, requestId: "a".repeat(161) },
    { ...request, frameId: -1 }, { ...request, frameId: 1.5 },
    { ...request, frameId: Number.MAX_SAFE_INTEGER + 1 }, { ...request, frameId: "123" },
    { ...request, tap: null }, { ...request, tap: { x: NaN, y: 0.5 } },
    { ...request, tap: { x: 0.5, y: Infinity } }, { ...request, tap: { x: -0.01, y: 0.5 } },
    { ...request, tap: { x: 0.5, y: 1.01 } }, { ...request, tap: { x: "0.5", y: 0.5 } },
  ])("rejects malformed live request %# without clamping or frame substitution", value => {
    expect(validLiveTargetScanRequest(value)).toBe(false);
  });
});
