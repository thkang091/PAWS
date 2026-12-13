import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, PanResponder, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useVideoPlayer, type VideoThumbnail } from "expo-video";
import Svg, { Circle, Polygon } from "react-native-svg";
import { PressScale } from "@/components/ui/PressScale";
import { accent, bg, border, radius, space, text } from "@/constants/design";
import { GameButton, GameNote, ui } from "./GameFlowUI";
import { isValidTargetQuad, moveTargetCorner, type TargetQuad } from "./soloTargetGeometry";
import type { SoloVideoTargetReference } from "./soloVideoVerification";

type Props = {
  uri: string;
  cueVideoMs: number;
  originalPolygon: readonly { x: number; y: number }[];
  originalFrame: { width: number; height: number };
  disabled: boolean;
  value: SoloVideoTargetReference | null;
  onChange: (value: SoloVideoTargetReference | null) => void;
};

/** Bind the selected physical mat to a real decoded frame, not the moving preview. */
export default function SoloReviewTarget({ uri, cueVideoMs, originalPolygon, originalFrame, disabled, value, onChange }: Props) {
  const player = useVideoPlayer(uri, instance => { instance.muted = true; instance.loop = false; });
  const [thumbnail, setThumbnail] = useState<VideoThumbnail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [reloading, setReloading] = useState(false);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [draft, setDraft] = useState<TargetQuad | null>(() => isValidTargetQuad(originalPolygon)
    ? originalPolygon.map(point => ({ ...point })) as unknown as TargetQuad : null);
  const [selected, setSelected] = useState(0);
  const mounted = useRef(true);
  const callbacks = useRef({ onChange });
  callbacks.current = { onChange };
  const imageRatio = thumbnail ? thumbnail.width / thumbnail.height : 1;
  const width = Math.min(availableWidth, 420 * imageRatio);
  const height = width / imageRatio;
  const current = useRef({ draft, disabled, width, height, value, selected });
  current.current = { draft, disabled, width, height, value, selected };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    let active = true, started = false, settled = false;
    setThumbnail(null); setFailure(null);
    callbacks.current.onChange(null);
    const fail = (message: string) => {
      if (!active || settled) return;
      settled = true;
      clearTimeout(timer);
      setFailure(message);
    };
    const generate = async () => {
      if (started || !active || settled) return;
      started = true;
      try {
        const frames = await player.generateThumbnailsAsync([0], { maxWidth: 720, maxHeight: 1280 });
        if (!active || settled) return;
        const frame = frames[0];
        const actualMs = frame?.actualTime * 1000;
        const referenceRatio = originalFrame.width / originalFrame.height;
        if (!frame || !Number.isFinite(actualMs) || actualMs < 0 || actualMs >= cueVideoMs || actualMs > 500 ||
          !Number.isFinite(frame.width) || !Number.isFinite(frame.height) || frame.width <= 0 || frame.height <= 0 ||
          !Number.isFinite(referenceRatio) || referenceRatio <= 0 ||
          Math.abs(frame.width / frame.height / referenceRatio - 1) > 0.01) {
          fail("The recorded target frame could not be matched to this round. Retake the round if reloading does not help.");
          return;
        }
        settled = true; clearTimeout(timer); setThumbnail(frame);
      } catch {
        fail("Couldn’t load the recorded target frame. Reload it or retake the round.");
      }
    };
    const timer = setTimeout(() => fail("The target frame took too long to load. Try reloading it."), 12000);
    const listener = player.addListener("statusChange", event => {
      if (event.status === "readyToPlay") void generate();
      else if (event.status === "error") fail("The recorded target frame is unavailable. Reload it or retake the round.");
    });
    if (player.status === "readyToPlay") void generate();
    else if (player.status === "error") fail("The recorded target frame is unavailable. Reload it or retake the round.");
    return () => { active = false; clearTimeout(timer); listener.remove(); };
  }, [player, cueVideoMs, originalFrame.width, originalFrame.height, attempt]);

  const update = (corner: number, point: { x: number; y: number }) => {
    const state = current.current;
    if (state.disabled || state.value || !state.draft) return;
    const next = moveTargetCorner(state.draft, corner, point);
    current.current.draft = next;
    setDraft(next);
  };
  const updateRef = useRef(update);
  updateRef.current = update;
  const drag = useRef<{ corner: number; x: number; y: number } | null>(null);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: event => {
      const state = current.current;
      return !state.disabled && !state.value && !!state.draft && state.width > 0 && state.height > 0 &&
        state.draft.some(point => Math.hypot(point.x * state.width - event.nativeEvent.locationX,
          point.y * state.height - event.nativeEvent.locationY) <= 36);
    },
    onMoveShouldSetPanResponder: () => drag.current !== null,
    onPanResponderGrant: event => {
      const state = current.current;
      if (!state.draft || state.width <= 0 || state.height <= 0) return;
      const x = event.nativeEvent.locationX / state.width, y = event.nativeEvent.locationY / state.height;
      const distances = state.draft.map(point => Math.hypot((point.x - x) * state.width, (point.y - y) * state.height));
      const corner = distances.indexOf(Math.min(...distances));
      if (distances[corner] > 36) return;
      setSelected(corner);
      drag.current = { corner, x: state.draft[corner].x, y: state.draft[corner].y };
    },
    onPanResponderMove: (_event, gesture) => {
      const active = drag.current, state = current.current;
      if (!active || state.width <= 0 || state.height <= 0) return;
      updateRef.current(active.corner, { x: active.x + gesture.dx / state.width, y: active.y + gesture.dy / state.height });
    },
    onPanResponderRelease: () => { drag.current = null; },
    onPanResponderTerminate: () => { drag.current = null; },
  }), []);

  const confirm = () => {
    if (disabled || !thumbnail || !draft || !isValidTargetQuad(draft)) return;
    callbacks.current.onChange({ timestampMs: thumbnail.actualTime * 1000,
      polygon: draft.map(point => ({ ...point })), frameWidth: thumbnail.width, frameHeight: thumbnail.height });
  };
  const nudge = (dx: number, dy: number) => {
    const state = current.current;
    if (state.draft) update(state.selected, { x: state.draft[state.selected].x + dx, y: state.draft[state.selected].y + dy });
  };
  const reload = async () => {
    if (disabled || reloading) return;
    setReloading(true);
    try {
      await player.replaceAsync(uri);
      if (mounted.current) setAttempt(value => value + 1);
    } catch {
      if (mounted.current) setFailure("The recorded target frame is unavailable. Retake the round if reloading does not help.");
    } finally { if (mounted.current) setReloading(false); }
  };

  return <View style={styles.section}>
    <Text style={ui.sectionTitle}>Confirm the recorded target</Text>
    <Text style={ui.caption}>Mark the same mat you chose before recording. This helps follow it as your phone moves.</Text>
    {failure ? <View style={styles.loading} accessibilityRole="alert"><GameNote>{failure}</GameNote>
      <GameButton secondary label={reloading ? "Reloading frame…" : "Reload target frame"} disabled={disabled || reloading} onPress={reload} />
    </View> : !thumbnail ? <View style={styles.loading} accessibilityLiveRegion="polite">
      <ActivityIndicator color={text.primary} /><Text style={ui.caption}>Loading the recorded first frame…</Text>
    </View> : <>
      <View style={styles.frameLayout} onLayout={event => setAvailableWidth(event.nativeEvent.layout.width)}>
        {width > 0 ? <View style={[styles.frame, { width, height }]}>
          <Image source={thumbnail} style={StyleSheet.absoluteFill} contentFit="fill" accessibilityLabel="Recorded first frame for selecting your mat" />
          <View style={StyleSheet.absoluteFill} {...pan.panHandlers} accessible={false} />
          {draft ? <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
            <Polygon points={draft.map(point => `${point.x * width},${point.y * height}`).join(" ")}
              fill="rgba(209,239,161,0.16)" stroke={value ? "#C5E8AA" : accent.deep} strokeWidth={3} />
            {draft.map((point, index) => <Circle key={index} cx={point.x * width} cy={point.y * height} r={selected === index && !value ? 9 : 7}
              fill={accent.deep} stroke={text.primary} strokeWidth={2} />)}
          </Svg> : null}
        </View> : null}
      </View>
      <Text style={ui.small}>Recorded frame at {thumbnail.actualTime.toFixed(3)}s</Text>
      {!value ? <>
        <Text style={ui.small}>Drag the four corners to the mat’s edges. You can also select a corner and use the arrows.</Text>
        <View style={styles.actions} accessibilityRole="radiogroup" accessibilityLabel="Target corner">
          {[0, 1, 2, 3].map(index => <PressScale key={index} accessibilityRole="radio" accessibilityLabel={`Corner ${index + 1}`}
            accessibilityState={{ checked: selected === index, disabled }} disabled={disabled} onPress={() => setSelected(index)}
            style={[styles.control, selected === index && styles.selected]}><Text style={ui.small}>{index + 1}</Text></PressScale>)}
          {([{ label: "Left", glyph: "←", dx: -0.01, dy: 0 }, { label: "Up", glyph: "↑", dx: 0, dy: -0.01 },
            { label: "Down", glyph: "↓", dx: 0, dy: 0.01 }, { label: "Right", glyph: "→", dx: 0.01, dy: 0 }] as const).map(action =>
            <PressScale key={action.label} accessibilityRole="button" accessibilityLabel={`Move selected corner ${action.label.toLowerCase()}`}
              accessibilityState={{ disabled }} disabled={disabled} onPress={() => nudge(action.dx, action.dy)} style={styles.control}>
              <Text style={ui.cardName}>{action.glyph}</Text>
            </PressScale>)}
        </View>
        <GameButton secondary label="Confirm this mat" disabled={disabled || !draft} onPress={confirm} />
      </> : <View style={styles.confirmed} accessibilityLiveRegion="polite">
        <Text style={ui.cardName}>Recorded target confirmed</Text>
        <GameButton secondary label="Adjust target" disabled={disabled} onPress={() => callbacks.current.onChange(null)} />
      </View>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: space.md, padding: space.md, borderWidth: 1, borderColor: border.soft, borderRadius: radius.card },
  loading: { gap: space.md, alignItems: "center", paddingVertical: space.md },
  frameLayout: { width: "100%", alignItems: "center" },
  frame: { overflow: "hidden", borderRadius: radius.card, backgroundColor: "#17211B" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  control: { minHeight: 44, minWidth: 36, paddingHorizontal: space.sm, alignItems: "center", justifyContent: "center", borderRadius: radius.card, backgroundColor: bg.subtle },
  selected: { backgroundColor: accent.primary },
  confirmed: { gap: space.sm },
});
