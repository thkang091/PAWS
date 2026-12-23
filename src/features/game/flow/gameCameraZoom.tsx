import { useState } from "react";
import { Platform, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { PressScale } from "@/components/ui/PressScale";

/** Every game camera opens a little wider than normal, so the dog and the mat fit in small rooms. */
export const GAME_WIDE_ZOOM = 0.7;

/** False on phones without an ultra-wide back camera and in older app builds; those stay at 1x. */
const wideZoomAvailable = (() => {
  if (Platform.OS !== "ios") return false;
  try { return requireOptionalNativeModule("ExpoCamera")?.pawsWideZoomAvailable === true; }
  catch { return false; }
})();

export type GameCameraZoom = { available: boolean; wide: boolean; toggle: () => void };

/** Only the back camera has a wider lens. */
export function useGameCameraZoom(facing: "back" | "front" = "back"): GameCameraZoom {
  const [chosen, setChosen] = useState(true);
  const available = wideZoomAvailable && facing === "back";
  return { available, wide: available && chosen, toggle: () => setChosen(value => !value) };
}

export const wideZoomProps = (wide: boolean) => wide ? { pawsWideZoom: GAME_WIDE_ZOOM } : {};

export function GameZoomButton({ zoom, disabled = false, style }: { zoom: GameCameraZoom; disabled?: boolean; style: StyleProp<ViewStyle> }) {
  return <PressScale accessibilityRole="button" accessibilityLabel={zoom.wide ? "Zoom 0.7×. Switch to 1×" : "Zoom 1×. Switch to 0.7×"}
    accessibilityState={{ disabled }} disabled={disabled} onPress={zoom.toggle} style={style}>
    <Text style={styles.label}>{zoom.wide ? "0.7×" : "1×"}</Text>
  </PressScale>;
}

const styles = StyleSheet.create({ label: { color: "#FFFFFF", fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] } });
