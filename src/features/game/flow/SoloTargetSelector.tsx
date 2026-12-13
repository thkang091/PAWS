import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, PanResponder, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Polygon } from "react-native-svg";
import { PressScale } from "@/components/ui/PressScale";
import { accent, radius, scene, space, text } from "@/constants/design";
import { imageToTargetViewport, isValidTargetQuad, manualTargetAt, moveTargetCorner,
  targetViewportToImage, validTargetScanResult, validTargetSize,
  type SoloTargetRegion, type TargetPoint, type TargetQuad, type TargetScanResult, type TargetSize } from "./soloTargetGeometry";

import { reprojectTargetQuad } from "./soloTargetTracking";
import type { useSoloTargetTracking } from "./useSoloTargetTracking";

export type SoloTargetSelectorProps = {
  viewport: TargetSize;
  /** Actual upright camera dimensions. Never supply an assumed aspect ratio. */
  frame: TargetSize | null;
  mirrored?: boolean;
  enabled: boolean;
  value: SoloTargetRegion | null;
  onChange: (value: SoloTargetRegion | null) => void;
  scanAvailable: boolean;
  /** Local live-frame scan; older native builds fall back to a disposed setup clip. */
  onScan?: (tapViewport: TargetPoint) => Promise<TargetScanResult>;
  onBusyChange?: (busy: boolean) => void;
  resetToken?: string | number;
  controlsBottom?: number;
  headingTop?: number;
  /** Internal geometry updates only; controls and confirmed settings stay unchanged. */
  tracking?: ReturnType<typeof useSoloTargetTracking>;
};

type Draft = { corners: TargetQuad; frame: TargetSize; method: SoloTargetRegion["method"]; frameId?: number; seedId?: string };
const withinViewport = (quad: TargetQuad, frame: TargetSize, viewport: TargetSize, mirrored: boolean) =>
  quad.every(p => {
    const projected = imageToTargetViewport(p, frame, viewport, mirrored);
    return projected.x >= 0 && projected.x <= 1 && projected.y >= 0 && projected.y <= 1;
  });

export default function SoloTargetSelector({ viewport, frame, mirrored = false, enabled, value,
  onChange, scanAvailable, onScan, onBusyChange, resetToken = 0, controlsBottom = 16, headingTop = 14, tracking }: SoloTargetSelectorProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedCorner, setSelectedCorner] = useState<number | null>(null);
  const generation = useRef(0);
  const mounted = useRef(true);
  const callbacks = useRef({ onChange, onBusyChange });
  callbacks.current = { onChange, onBusyChange };
  const current = useRef({ draft, viewport, frame, mirrored, enabled, busy, value, selectedCorner });
  current.current = { draft, viewport, frame, mirrored, enabled, busy, value, selectedCorner };
  const trackingRef = useRef(tracking); trackingRef.current = tracking;
  const lastTracked = useRef<{ seedId: string; corners: TargetQuad; frameId: number } | null>(null);
  const edited = useRef(false);
  const resetKey = `${resetToken}:${viewport.width}:${viewport.height}:${mirrored}`;
  const previousKey = useRef(resetKey);

  const publishDraft = (next: Draft | null) => { current.current.draft = next; setDraft(next); };
  const seedDraft = (next: Draft, initial = false) => {
    const tracker = trackingRef.current;
    // Only a fresh nomination may use the latest frame. Existing draft edits
    // retain the exact frame whose geometry they describe.
    const seed = tracker && (initial || next.frameId !== undefined)
      ? tracker.seed(next.corners, next.frame, next.frameId) : null;
    const seeded = { ...next, seedId: seed?.id, frameId: seed?.frameId ?? next.frameId };
    lastTracked.current = seed ? { seedId: seed.id, corners: seed.corners, frameId: seed.frameId } : null;
    edited.current = false;
    publishDraft(seeded);
  };
  const finishEdit = () => {
    const next = current.current.draft;
    if (edited.current && next) seedDraft(next);
  };
  const finishEditRef = useRef(finishEdit); finishEditRef.current = finishEdit;

  const setWorking = (working: boolean) => {
    current.current.busy = working;
    setBusy(working);
    callbacks.current.onBusyChange?.(working);
  };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; generation.current += 1; callbacks.current.onBusyChange?.(false); };
  }, []);
  useEffect(() => {
    if (previousKey.current === resetKey) return;
    previousKey.current = resetKey;
    generation.current += 1;
    publishDraft(null); setBusy(false); setNotice(null); setSelectedCorner(null); setManual(false);
    lastTracked.current = null; edited.current = false; trackingRef.current?.clear();
    callbacks.current.onChange(null); callbacks.current.onBusyChange?.(false);
  }, [resetKey]);
  useEffect(() => {
    if (enabled) return;
    generation.current += 1;
    setBusy(false); callbacks.current.onBusyChange?.(false);
  }, [enabled]);
  useEffect(() => {
    if (value && isValidTargetQuad(value.corners) && validTargetSize({ width: value.frameWidth, height: value.frameHeight })) {
      // Lock snapshots the game reference once, not the live outline.
      if (!current.current.draft?.seedId) publishDraft({ ...current.current.draft,
        corners: value.corners, frame: { width: value.frameWidth, height: value.frameHeight }, method: value.method });
    }
  }, [value]);
  useEffect(() => {
    const observation = tracking?.snapshot.observation;
    const saved = current.current.draft;
    if (!saved?.seedId || !observation || observation.seedId !== saved.seedId || observation.phase !== "tracking" || !observation.corners) return;
    const previous = lastTracked.current;
    if (previous?.seedId !== saved.seedId || observation.frameId <= previous.frameId) return;
    const corners = edited.current ? reprojectTargetQuad(saved.corners, previous.corners, observation.corners) : observation.corners;
    if (!corners) { trackingRef.current?.clear(); return; }
    lastTracked.current = { seedId: saved.seedId, corners: observation.corners, frameId: observation.frameId };
    publishDraft({ ...saved, corners, frame: { width: observation.frameWidth, height: observation.frameHeight }, frameId: observation.frameId });
  }, [tracking?.snapshot.observation]);
  useEffect(() => {
    const saved = current.current.draft;
    if (!saved || !validTargetSize(frame)) return;
    if (Math.abs(frame.width / frame.height - saved.frame.width / saved.frame.height) <= 0.005) return;
    generation.current += 1;
    publishDraft(null); setBusy(false); setSelectedCorner(null);
    lastTracked.current = null; edited.current = false; trackingRef.current?.clear();
    setNotice("The camera view changed. Select the target again.");
    callbacks.current.onChange(null); callbacks.current.onBusyChange?.(false);
  }, [frame?.width, frame?.height]);

  const startManual = (tap: TargetPoint, dimensions = current.current.frame) => {
    if (!validTargetSize(dimensions) || !validTargetSize(current.current.viewport)) {
      setNotice("Waiting for the camera dimensions. Keep the camera still.");
      return;
    }
    seedDraft({ corners: manualTargetAt(tap, dimensions, current.current.viewport, current.current.mirrored), frame: dimensions, method: "manual" }, true);
    setSelectedCorner(null);
    setNotice("Manual boundary. Drag each corner to the target edge, then lock it.");
  };

  const tapTarget = async (tap: TargetPoint) => {
    if (!current.current.enabled || current.current.busy || !validTargetSize(current.current.viewport)) return;
    callbacks.current.onChange(null);
    if (manual || !scanAvailable || !onScan) { startManual(tap); return; }
    const token = ++generation.current;
    setWorking(true); setNotice("Finding the target edges…");
    try {
      const result = await onScan(tap);
      if (!mounted.current || token !== generation.current || !current.current.enabled) return;
      if (!validTargetScanResult(result)) throw new Error("The scan did not return a usable boundary.");
      const dimensions = { width: result.frameWidth, height: result.frameHeight };
      const candidate = result.selectedIndex === null ? null : result.candidates[result.selectedIndex];
      if (!candidate || !withinViewport(candidate.corners, dimensions, current.current.viewport, current.current.mirrored)) {
        startManual(tap, dimensions);
        setNotice("No complete boundary found at your tap. Adjust these corners manually.");
      } else {
        if (result.version === 2) {
          // Both initialization methods feed the same tracker. A live scan must
          // use its exact buffered frame, never a newer frame with old corners.
          seedDraft({ corners: candidate.corners, frame: dimensions, method: "vision-rectangle", frameId: result.frameId });
        } else {
          // Legacy scans describe a separate movie, never the latest live frame.
          publishDraft({ corners: candidate.corners, frame: dimensions, method: "vision-rectangle" });
        }
        setNotice("Boundary found. Check the corners before locking the target.");
      }
    } catch {
      if (!mounted.current || token !== generation.current || !current.current.enabled) return;
      startManual(tap);
      setNotice("The scan could not finish. Set the boundary manually, or tap again to retry.");
    } finally {
      if (mounted.current && token === generation.current) setWorking(false);
    }
  };
  const tapCallback = useRef(tapTarget);
  tapCallback.current = tapTarget;
  const drag = useRef<{ corner: number | null; moved: boolean; start: TargetPoint } | null>(null);
  const updateCorner = (index: number, viewportPoint: TargetPoint) => {
    const c = current.current;
    if (!c.draft || !c.enabled || c.busy) return;
    const imagePoint = targetViewportToImage({ x: Math.max(0, Math.min(1, viewportPoint.x)), y: Math.max(0, Math.min(1, viewportPoint.y)) }, c.draft.frame, c.viewport, c.mirrored);
    const corners = moveTargetCorner(c.draft.corners, index, imagePoint);
    if (corners === c.draft.corners) return;
    callbacks.current.onChange(null);
    const next: Draft = { ...c.draft, corners, method: "manual" };
    edited.current = true;
    publishDraft(next); setNotice("Corners adjusted. Lock the target when the boundary matches.");
  };
  const updateRef = useRef(updateCorner); updateRef.current = updateCorner;
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => current.current.enabled && !current.current.busy && validTargetSize(current.current.viewport),
    onMoveShouldSetPanResponder: () => current.current.enabled && !current.current.busy,
    onPanResponderGrant: event => {
      const c = current.current;
      const point = { x: event.nativeEvent.locationX / c.viewport.width, y: event.nativeEvent.locationY / c.viewport.height };
      let corner: number | null = null;
      if (c.draft) {
        const distances = c.draft.corners.map(p => {
          const v = imageToTargetViewport(p, c.draft!.frame, c.viewport, c.mirrored);
          return Math.hypot((v.x - point.x) * c.viewport.width, (v.y - point.y) * c.viewport.height);
        });
        const nearest = distances.indexOf(Math.min(...distances));
        if (distances[nearest] <= 30) corner = nearest;
      }
      drag.current = { corner, moved: false, start: point };
    },
    onPanResponderMove: (_event, gesture) => {
      const active = drag.current, c = current.current;
      if (!active) return;
      if (Math.hypot(gesture.dx, gesture.dy) > 4) active.moved = true;
      if (active.corner !== null) updateRef.current(active.corner, {
        x: active.start.x + gesture.dx / c.viewport.width, y: active.start.y + gesture.dy / c.viewport.height,
      });
    },
    onPanResponderRelease: () => {
      const active = drag.current, c = current.current;
      drag.current = null;
      if (!active) return;
      if (active.moved) { finishEditRef.current(); return; }
      if (active.corner !== null) { setSelectedCorner(active.corner); return; }
      if (c.draft && c.selectedCorner !== null) { updateRef.current(c.selectedCorner, active.start); finishEditRef.current(); setSelectedCorner(null); return; }
      if (!c.draft) void tapCallback.current(active.start);
    },
    onPanResponderTerminate: () => { drag.current = null; finishEditRef.current(); },
  }), []);

  const reset = (manualOnly: boolean) => {
    generation.current += 1;
    publishDraft(null); setNotice(null); setSelectedCorner(null); setManual(manualOnly);
    lastTracked.current = null; edited.current = false; trackingRef.current?.clear();
    callbacks.current.onChange(null);
  };
  if (!validTargetSize(viewport)) return null;
  const trackConfirmed = !!draft?.seedId && tracking?.snapshot.observation?.seedId === draft.seedId && tracking.snapshot.observation.phase === "tracking";
  const projected = value && tracking && !trackConfirmed ? undefined
    : draft?.corners.map(p => imageToTargetViewport(p, draft.frame, viewport, mirrored));
  const canLock = !!draft && isValidTargetQuad(draft.corners) && withinViewport(draft.corners, draft.frame, viewport, mirrored) && enabled && !busy;
  const label = value ? "Target locked" : busy ? "Scanning target…" : draft ? "Match all four corners" : "Tap your mat or target";

  return <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
    <View style={StyleSheet.absoluteFill} {...pan.panHandlers} accessible accessibilityLabel="Target area. Tap the target, then drag its four corners to the edges." />
    <Svg width={viewport.width} height={viewport.height} style={StyleSheet.absoluteFill} pointerEvents="none">
      {projected ? <>
        <Polygon points={projected.map(p => `${p.x * viewport.width},${p.y * viewport.height}`).join(" ")} fill="rgba(244,242,192,0.15)" stroke={value ? "#C5E8AA" : accent.deep} strokeWidth={3} strokeDasharray={value ? undefined : "8 5"} />
        {enabled ? projected.map((p, index) => <Circle key={index} cx={p.x * viewport.width} cy={p.y * viewport.height} r={selectedCorner === index ? 11 : 8} fill={accent.deep} stroke={text.primary} strokeWidth={2} />) : null}
      </> : null}
    </Svg>
    {enabled ? <View pointerEvents="none" style={[styles.heading, { top: headingTop }]}><Text style={styles.title}>{label}</Text></View> : null}
    {enabled ? <View style={[styles.controls, { bottom: controlsBottom }]}>
      {busy ? <ActivityIndicator color={accent.deep} /> : null}
      <Text accessibilityLiveRegion="polite" style={styles.hint}>{notice ?? (value ? "Keep the target aligned with the outline." : manual || !scanAvailable
        ? "Tap the target, adjust its corners, then lock it."
        : "Hold the phone still. The scan suggests edges for you to review.")}</Text>
      {!busy ? <View style={styles.buttons}>
        {draft && !value ? <PressScale accessibilityRole="button" accessibilityLabel="Lock target boundary" disabled={!canLock} onPress={() => {
          const latest = current.current.draft;
          if (!canLock || !latest) return;
          // This existing action explicitly confirms all four corners against
          // the current live image. It may nominate a fresh manual reference
          // after the approximate initial guide lost tracking during edits.
          if (!trackConfirmed) {
            seedDraft({ ...latest, frameId: undefined }, true);
          }
          callbacks.current.onChange({ corners: latest.corners, frameWidth: latest.frame.width, frameHeight: latest.frame.height,
            coordinateSpace: "video-top-left", method: latest.method, confirmed: true });
          setSelectedCorner(null); setNotice(null);
        }} style={[styles.primary, !canLock && styles.disabled]}><Text style={styles.primaryText}>Lock target</Text></PressScale> : null}
        {draft ? <PressScale accessibilityRole="button" onPress={() => reset(manual)} style={styles.secondary}><Text style={styles.secondaryText}>Choose again</Text></PressScale> : null}
        {!draft && scanAvailable && !manual ? <PressScale accessibilityRole="button" onPress={() => reset(true)} style={styles.secondary}><Text style={styles.secondaryText}>Set manually</Text></PressScale> : null}
        {!draft && scanAvailable && manual ? <PressScale accessibilityRole="button" onPress={() => reset(false)} style={styles.secondary}><Text style={styles.secondaryText}>Use scan</Text></PressScale> : null}
      </View> : null}
      {draft && !value && !busy ? <Text style={styles.small}>Drag a corner, or tap a corner then its new position.</Text> : null}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  heading: { position: "absolute", top: 14, alignSelf: "center", borderRadius: radius.pill, backgroundColor: "rgba(28,27,26,0.74)", paddingHorizontal: space.lg, paddingVertical: space.sm },
  title: { color: text.inverse, fontWeight: "600", fontSize: 14 },
  controls: { position: "absolute", left: 14, right: 14, borderRadius: radius.card, padding: space.md, gap: space.sm, backgroundColor: "rgba(28,27,26,0.84)" },
  hint: { color: text.inverse, textAlign: "center", fontSize: 13, lineHeight: 18 },
  small: { color: "#E7E6DE", textAlign: "center", fontSize: 11, lineHeight: 15 },
  buttons: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, flexWrap: "wrap" },
  primary: { minHeight: 44, paddingHorizontal: space.lg, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: accent.deep },
  primaryText: { color: text.primary, fontWeight: "600", fontSize: 14 },
  secondary: { minHeight: 44, paddingHorizontal: space.md, justifyContent: "center", borderRadius: radius.pill, backgroundColor: scene.sageDeep },
  secondaryText: { color: text.inverse, fontSize: 13, fontWeight: "600" },
  disabled: { opacity: 0.45 },
});
