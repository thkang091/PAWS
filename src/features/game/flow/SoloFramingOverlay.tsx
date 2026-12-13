import { StyleSheet, Text, View } from "react-native";
import { ArrowsClockwiseIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import type { SoloFramingSnapshot, SoloFramingStatus } from "./soloFramingGuide";
import { soloCameraStyles } from "./soloCameraStyles";

function FramingMetric({ label, status }: { label: string; status: SoloFramingStatus }) {
  const value = status === "good" ? label === "Visibility" ? "Detected" : "Good" : status === "adjust" ? "Adjust" : "—";
  return <View style={soloCameraStyles.framingMetric} accessible accessibilityLabel={`${label}: ${status === "unknown" ? "Not confirmed" : value}`}>
    <Text style={soloCameraStyles.framingMetricLabel}>{label}</Text>
    <View style={soloCameraStyles.framingMetricValueRow}>
      <View style={[soloCameraStyles.framingMetricDot, status === "good" && soloCameraStyles.framingMetricDotGood,
        status === "adjust" && soloCameraStyles.framingMetricDotAdjust]} />
      <Text style={soloCameraStyles.framingMetricValue}>{value}</Text>
    </View>
  </View>;
}

export function SoloFramingFeedback({ snapshot, onReset }: { snapshot: SoloFramingSnapshot; onReset?: () => void }) {
  const hint = snapshot.phase === "unavailable" ? "Tracking unavailable · frame manually"
    : snapshot.hint ?? (snapshot.phase === "tracking" && snapshot.visibility === "good" ? "Dog detected"
      : snapshot.phase === "tracking" ? "Finding your dog again…" : "Place your dog inside the frame");
  return <View style={soloCameraStyles.framingFeedback} testID="solo-framing-feedback">
    <View style={soloCameraStyles.framingMetrics}>
      <FramingMetric label="Distance" status={snapshot.distance} />
      <FramingMetric label="Visibility" status={snapshot.visibility} />
      <FramingMetric label="Position" status={snapshot.position} />
    </View>
    <View style={soloCameraStyles.framingHintRow}>
      <View style={soloCameraStyles.hintSpacer} />
      <Text style={soloCameraStyles.framingHint} accessibilityLiveRegion="polite">{hint}</Text>
      {onReset && (snapshot.phase === "tracking" || snapshot.phase === "lost") ? <PressScale
        accessibilityRole="button" accessibilityLabel="Recenter tracking" onPress={onReset} style={soloCameraStyles.resetTracking}>
        <ArrowsClockwiseIcon size={17} color="#DEE6D8" />
      </PressScale> : <View style={soloCameraStyles.hintSpacer} />}
    </View>
  </View>;
}

export function SoloFramingReticle({ snapshot, width, height }: {
  snapshot: SoloFramingSnapshot; width: number; height: number;
}) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  // Corner marks are a manual framing guide, never a detected dog. The real
  // box stays through recording, with subdued styling during brief reacquisition.
  const box = snapshot.phase === "tracking" ? snapshot.box : undefined;
  const guideWidth = Math.min(width * 0.72, 360);
  const compact = height < 740;
  const guideHeight = Math.min(height * (compact ? 0.28 : 0.34), guideWidth);
  return <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false} testID="solo-framing-reticle">
    {box ? <View style={[styles.reticle, { left: box.x * width, top: box.y * height, width: box.width * width, height: box.height * height }]}>
      <View testID="solo-tracked-dog-box" style={[styles.trackedBox, snapshot.visibility !== "good" && styles.uncertain]} />
    </View> : <View testID="solo-centering-reticle" style={[styles.reticle, {
      left: (width - guideWidth) / 2, top: height * (compact ? 0.40 : 0.44) - guideHeight / 2, width: guideWidth, height: guideHeight,
    }]}>
      <View style={[styles.corner, styles.topLeft]} /><View style={[styles.corner, styles.topRight]} />
      <View style={[styles.corner, styles.bottomLeft]} /><View style={[styles.corner, styles.bottomRight]} />
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  reticle: { position: "absolute" },
  corner: { position: "absolute", width: 30, height: 30, borderColor: "rgba(255,255,255,0.65)" },
  topLeft: { top: 0, left: 0, borderTopWidth: 2, borderLeftWidth: 2, borderTopLeftRadius: 12 },
  topRight: { top: 0, right: 0, borderTopWidth: 2, borderRightWidth: 2, borderTopRightRadius: 12 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: 2, borderLeftWidth: 2, borderBottomLeftRadius: 12 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: 2, borderRightWidth: 2, borderBottomRightRadius: 12 },
  trackedBox: { ...StyleSheet.absoluteFill, borderWidth: 2, borderRadius: 12, borderColor: "rgba(217,237,185,0.95)" },
  uncertain: { borderColor: "rgba(255,255,255,0.35)", borderStyle: "dashed" },
});
