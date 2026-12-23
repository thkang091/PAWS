import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, PanResponder, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { PressScale } from "@/components/ui/PressScale";
import { accent, radius, scene, space, text } from "@/constants/design";
import { imageToTargetViewport, isValidTargetQuad, targetViewportToImage, validTargetSize,
  type SoloTargetRegion, type TargetPoint, type TargetQuad, type TargetSize } from "./soloTargetGeometry";
import { boxAround, boxQuad, dragMatBox, matOutlineFromScan, validMatBox, type BoxHandle, type MatBox, type MatScanResult } from "./soloMatOutline";
import { reprojectTargetPoints } from "./soloTargetTracking";
import type { useSoloTargetTracking } from "./useSoloTargetTracking";

type Props = {
  viewport: TargetSize;
  /** Actual upright camera dimensions. */
  frame: TargetSize | null;
  enabled: boolean;
  value: SoloTargetRegion | null;
  onChange: (value: SoloTargetRegion | null) => void;
  onScan: (box: MatBox) => Promise<MatScanResult>;
  tracking: ReturnType<typeof useSoloTargetTracking>;
  resetToken: string;
  headingTop: number;
  controlsBottom: number;
};

/** A mat on a known camera frame. The tracker carries its corners; the outline follows them. */
type Mat = { seedId: string | null; seedCorners: TargetQuad; corners: TargetQuad; outlines: readonly (readonly TargetPoint[])[]; frame: TargetSize; outlined: boolean };

const RESCAN_MS = 700;
const SETTLE_MS = 150;
const SCAN_TIMEOUT_MS = 2500;
const UNCONFIRMED_MS = 1500;
const HANDLE_REACH = 36;
const MIN_BOX = 72;

/** The player frames the mat; the phone keeps looking for its outline inside that box. */
export default function SoloMatSelector({ viewport, frame, enabled, value, onChange, onScan, tracking, resetToken, headingTop, controlsBottom }: Props) {
  const limits = useMemo<MatBox>(() => {
    const top = Math.min(headingTop + 44, viewport.height * 0.4), bottom = Math.max(viewport.height - controlsBottom - 60, top + MIN_BOX * 2);
    return { x: 12, y: top, width: Math.max(MIN_BOX, viewport.width - 24), height: Math.min(bottom, viewport.height) - top };
  }, [viewport.width, viewport.height, headingTop, controlsBottom]);
  const startingBox = (): MatBox => {
    const width = limits.width * 0.76, height = Math.min(limits.height * 0.6, width * 0.75);
    return { x: limits.x + (limits.width - width) / 2, y: limits.y + (limits.height - height) / 2, width, height };
  };
  /** Screen points. Null until the player moves it, so it stays centred while the layout settles. */
  const [ownBox, setOwnBox] = useState<MatBox | null>(null);
  const [mat, setMat] = useState<Mat | null>(null);
  const [dragging, setDragging] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const box = ownBox ?? startingBox();
  const generation = useRef(0);
  const current = useRef({ box, mat, enabled, value, viewport, frame, limits, onChange, onScan, tracking });
  current.current = { box, mat, enabled, value, viewport, frame, limits, onChange, onScan, tracking };

  const toScreen = (point: TargetPoint, size: TargetSize) => {
    const { viewport: v } = current.current, p = imageToTargetViewport(point, size, v);
    return { x: p.x * v.width, y: p.y * v.height };
  };
  const toImageBox = (b: MatBox, size: TargetSize): MatBox => {
    const { viewport: v } = current.current, limit = (n: number) => Math.max(0, Math.min(1, n));
    const a = targetViewportToImage({ x: b.x / v.width, y: b.y / v.height }, size, v);
    const c = targetViewportToImage({ x: (b.x + b.width) / v.width, y: (b.y + b.height) / v.height }, size, v);
    const x = limit(a.x), y = limit(a.y);
    return { x, y, width: limit(c.x) - x, height: limit(c.y) - y };
  };
  const screenBoxAround = (corners: TargetQuad, size: TargetSize): MatBox => {
    const around = boxAround(corners), a = toScreen(around, size);
    const b = toScreen({ x: around.x + around.width, y: around.y + around.height }, size), l = current.current.limits;
    const width = Math.max(MIN_BOX, Math.min(l.width, b.x - a.x)), height = Math.max(MIN_BOX, Math.min(l.height, b.y - a.y));
    return dragMatBox({ x: a.x, y: a.y, width, height }, "move", 0, 0, l, { width: MIN_BOX, height: MIN_BOX });
  };
  const forget = (nextBox?: MatBox) => {
    generation.current += 1;
    current.current.tracking.clear();
    setMat(null); setAttempts(0);
    if (nextBox) setOwnBox(nextBox);
  };

  const previousReset = useRef(resetToken);
  useEffect(() => {
    if (previousReset.current === resetToken) return;
    previousReset.current = resetToken;
    forget(); setDragging(false);
    current.current.onChange(null);
  }, [resetToken]);
  useEffect(() => () => { generation.current += 1; }, []);

  // Look again until an outline is found. The player can use the plain box at any time after one try.
  const searching = enabled && !value && !mat && !dragging && validTargetSize(frame) && validTargetSize(viewport);
  useEffect(() => {
    if (!searching) return;
    const token = ++generation.current;
    const live = () => token === generation.current;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(async () => {
      try {
        const { frame: size, box: screenBox } = current.current;
        if (!validTargetSize(size)) return;
        const imageBox = toImageBox(screenBox, size);
        if (!validMatBox(imageBox)) return;
        const scan = await Promise.race([current.current.onScan(imageBox),
          new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Mat scan timed out")), SCAN_TIMEOUT_MS); })]);
        if (!live()) return;
        const found = matOutlineFromScan(scan, imageBox);
        const scanned = { width: scan.frameWidth, height: scan.frameHeight };
        const visible = found?.corners.every(corner => {
          const p = imageToTargetViewport(corner, scanned, current.current.viewport);
          return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
        });
        const seed = found && visible ? current.current.tracking.seed(found.corners, scanned, scan.frameId) : null;
        if (found && seed) setMat({ seedId: seed.id, seedCorners: found.corners, corners: found.corners, outlines: found.outlines, frame: scanned, outlined: true });
      } catch { /* The box stays usable; the next pass tries again. */ }
      finally {
        clearTimeout(timeout);
        if (live()) setAttempts(count => count + 1);
      }
    }, attempts ? RESCAN_MS : SETTLE_MS);
    return () => { clearTimeout(timer); clearTimeout(timeout); if (live()) generation.current += 1; };
  }, [searching, attempts, box.x, box.y, box.width, box.height]);

  const observation = tracking.snapshot.observation;
  const tracked = !!mat?.seedId && observation?.seedId === mat.seedId && observation.phase === "tracking";
  useEffect(() => {
    const saved = current.current.mat;
    if (!saved?.seedId || !tracked || !observation?.corners) return;
    setMat({ ...saved, corners: observation.corners, frame: { width: observation.frameWidth, height: observation.frameHeight } });
  }, [observation]);
  // Before confirmation, a lost outline goes back to a box where the mat was last seen.
  const lost = !!mat && !value && observation?.seedId === mat.seedId && observation.phase === "lost";
  useEffect(() => {
    if (!mat || value || tracked) return;
    const timer = setTimeout(() => {
      const saved = current.current.mat;
      if (saved) forget(screenBoxAround(saved.corners, saved.frame));
    }, lost ? 0 : UNCONFIRMED_MS);
    return () => clearTimeout(timer);
  }, [mat?.seedId, !!value, tracked, lost]);

  const drag = useRef<{ handle: BoxHandle | null; from: MatBox; start: TargetPoint; moved: boolean } | null>(null);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => current.current.enabled && !current.current.value,
    onMoveShouldSetPanResponder: () => current.current.enabled && !current.current.value,
    onPanResponderGrant: ({ nativeEvent: { locationX: x, locationY: y } }) => {
      const c = current.current, from = c.mat ? screenBoxAround(c.mat.corners, c.mat.frame) : c.box;
      const corners: [BoxHandle, number, number][] = [["tl", from.x, from.y], ["tr", from.x + from.width, from.y],
        ["br", from.x + from.width, from.y + from.height], ["bl", from.x, from.y + from.height]];
      const nearest = corners.map(([handle, cx, cy]) => ({ handle, distance: Math.hypot(cx - x, cy - y) })).sort((a, b) => a.distance - b.distance)[0];
      const inside = x >= from.x && x <= from.x + from.width && y >= from.y && y <= from.y + from.height;
      drag.current = { handle: nearest.distance <= HANDLE_REACH ? nearest.handle : inside ? "move" : null, from, start: { x, y }, moved: false };
    },
    onPanResponderMove: (_event, { dx, dy }) => {
      const active = drag.current, c = current.current;
      if (!active?.handle || !c.enabled || c.value) return;
      if (!active.moved) {
        if (Math.hypot(dx, dy) <= 4) return;
        active.moved = true;
        forget(); setDragging(true);
      }
      setOwnBox(dragMatBox(active.from, active.handle, dx, dy, c.limits, { width: MIN_BOX, height: MIN_BOX }));
    },
    onPanResponderRelease: () => {
      const active = drag.current, c = current.current;
      drag.current = null; setDragging(false);
      if (!active || active.moved || active.handle || !c.enabled || c.value) return;
      // A tap elsewhere brings the box there.
      forget(dragMatBox(active.from, "move", active.start.x - active.from.x - active.from.width / 2,
        active.start.y - active.from.y - active.from.height / 2, c.limits, { width: MIN_BOX, height: MIN_BOX }));
    },
    onPanResponderTerminate: () => { drag.current = null; setDragging(false); },
  }), []);

  const lock = () => {
    const c = current.current;
    let chosen = c.mat;
    if (!chosen) {
      if (!validTargetSize(c.frame)) return;
      const corners = boxQuad(toImageBox(c.box, c.frame));
      if (!isValidTargetQuad(corners)) return;
      generation.current += 1;
      chosen = { seedId: c.tracking.seed(corners, c.frame)?.id ?? null, seedCorners: corners, corners, outlines: [corners], frame: c.frame, outlined: false };
      setMat(chosen);
    }
    c.onChange({ corners: chosen.corners, frameWidth: chosen.frame.width, frameHeight: chosen.frame.height,
      coordinateSpace: "video-top-left", method: chosen.outlined ? "mat-outline" : "manual", confirmed: true });
  };
  const chooseAgain = () => {
    const saved = current.current.mat;
    forget(saved ? screenBoxAround(saved.corners, saved.frame) : undefined);
    onChange(null);
  };

  if (!validTargetSize(viewport)) return null;
  // Once locked, a mat that is no longer followed is not drawn over whatever is there now.
  const shown = mat && (tracked || !value) ? mat : null;
  const path = shown?.outlines.map(outline => {
    const points = reprojectTargetPoints(outline, shown.seedCorners, shown.corners);
    return points ? `M${points.map(p => toScreen(p, shown.frame)).map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}Z` : "";
  }).join("");
  const handles = value || !enabled ? null : shown ? screenBoxAround(shown.corners, shown.frame) : box;
  const looking = !mat && attempts === 0;

  return <View style={StyleSheet.absoluteFill} pointerEvents="box-none" testID="solo-mat-selector">
    <View style={StyleSheet.absoluteFill} {...pan.panHandlers} pointerEvents={enabled && !value ? "auto" : "none"} accessible
      accessibilityLabel="Mat frame. Drag it over your mat, or drag a corner to resize it." />
    <Svg width={viewport.width} height={viewport.height} style={StyleSheet.absoluteFill} pointerEvents="none">
      {path ? <Path d={path} fill="rgba(244,242,192,0.15)" stroke={value ? "#C5E8AA" : accent.deep} strokeWidth={3} strokeLinejoin="round" /> : null}
      {handles && !shown ? <Rect x={handles.x} y={handles.y} width={handles.width} height={handles.height} rx={4} fill="none" stroke={accent.deep} strokeWidth={2.5} strokeDasharray="8 5" /> : null}
      {handles ? boxQuad(handles).map((p, index) => <Circle key={index} cx={p.x} cy={p.y} r={8} fill={accent.deep} stroke={text.primary} strokeWidth={2} />) : null}
    </Svg>
    {enabled ? <View pointerEvents="none" style={[styles.heading, { top: headingTop }]}><Text style={styles.title}>{value ? "Target locked" : "Frame your mat"}</Text></View> : null}
    {enabled ? <View style={[styles.controls, { bottom: controlsBottom }]} pointerEvents="box-none">
      {value ? <PressScale accessibilityRole="button" onPress={chooseAgain} style={styles.secondary}><Text style={styles.secondaryText}>Choose again</Text></PressScale>
        : <PressScale accessibilityRole="button" accessibilityLabel="Lock target" accessibilityState={{ busy: looking, disabled: looking || dragging }}
          disabled={looking || dragging} onPress={lock} style={styles.primary}>
          {looking && !dragging ? <ActivityIndicator color={text.primary} /> : <Text style={styles.primaryText}>Lock target</Text>}
        </PressScale>}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  heading: { position: "absolute", alignSelf: "center", borderRadius: radius.pill, backgroundColor: "rgba(28,27,26,0.74)", paddingHorizontal: space.lg, paddingVertical: space.sm },
  title: { color: text.inverse, fontWeight: "600", fontSize: 14 },
  controls: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  primary: { minHeight: 44, minWidth: 132, paddingHorizontal: space.lg, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: accent.deep },
  primaryText: { color: text.primary, fontWeight: "600", fontSize: 14 },
  secondary: { minHeight: 44, minWidth: 132, paddingHorizontal: space.lg, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: scene.sageDeep },
  secondaryText: { color: text.inverse, fontSize: 14, fontWeight: "600" },
});
