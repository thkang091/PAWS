import { StyleSheet, Text, View } from "react-native";
import { bg, pastel, radius, space, text } from "@/constants/design";
import type { SoloVideoVerification } from "@/features/dog-perception/videoReceipt";
import { CoinGlyph } from "@/components/ui/StatGlyphs";
import { GameNote, ui } from "./GameFlowUI";
import { SOLO_ROUND_SECONDS } from "./gameFlow";
import { formatHoldTime } from "./longestHoldPresentation";
import { scoreSoloVideo } from "./soloScore100";

const poseNames: Record<string, string> = { sit: "Sit", down: "Down", stand: "Stand", unknown: "Unclear posture" };
const metricNames: Record<string, string> = { hold_time: "Observed hold", combo_time: "Combo time", zone_hold: "Time in the mat", finish_time: "Finish time" };
const targetNames: Record<string, string> = { all_paws_inside: "All paws inside", all_paws_outside: "All paws outside", partial: "Partly inside", unknown: "Paw position unclear" };
const motionNames: Record<string, string> = { stationary: "Dog stationary", moving: "Dog moving", transitioning: "Changing posture", unknown: "Movement unclear" };

/** Presents an actual check without creating or saving a play record. */
export function SoloVideoResult({ verification, showStatus = false }: {
  verification: SoloVideoVerification; showStatus?: boolean;
}) {
  const { assessment, context } = verification;
  const score = scoreSoloVideo(context, assessment);
  const roundMs = SOLO_ROUND_SECONDS * 1000;
  const evidence = verification.evidence.segments.filter(segment => segment.endMs > context.cueVideoMs && segment.startMs < context.cueVideoMs + roundMs);
  return <>
    {showStatus ? <Text style={ui.sectionTitle} accessibilityLiveRegion="polite">{assessment.status === "verified" ? "Verified"
      : assessment.status === "unclear" ? "Couldn’t verify · no score" : "Not completed"}</Text> : null}
    {score.points !== null ? <View style={styles.result} testID="solo-score-100">
      <Text style={ui.caption}>Your score</Text>
      <Text style={styles.score} testID="solo-score-value" accessibilityLabel={`${score.points} out of ${score.maximum} points`}>
        {score.points}<Text style={styles.denominator}> / {score.maximum}</Text>
      </Text>
      {assessment.status === "verified" && assessment.scoreMs !== null ? <>
        <Text style={[ui.rowTitle, styles.center]}>{metricNames[assessment.metric] ?? "Verified time"} · {assessment.capped ? "At least " : ""}{formatHoldTime(assessment.scoreMs)}</Text>
      </> : null}
    </View> : null}
    {verification.silver || verification.gold ? <View style={styles.coins} testID="solo-coins" accessible
      accessibilityLabel={`${verification.silver ?? 0} silver paid, ${verification.gold ?? 0} gold earned`}>
      {verification.silver ? <><CoinGlyph size={20} tone="silver" /><Text style={ui.rowTitle}>−{verification.silver}</Text></> : null}
      {verification.gold ? <><CoinGlyph size={20} tone="gold" /><Text style={ui.rowTitle}>+{verification.gold}</Text></> : null}
    </View> : null}
    <GameNote>{assessment.reason}{assessment.status === "unclear" ? " No score awarded." : ""}</GameNote>
    {context.configuration.gameId === "trick-combo" ? <Text style={ui.caption}>{assessment.completedTricks} of 3 selected tricks confirmed</Text>
      : context.configuration.gameId === "red-light-green-light" ? <Text style={ui.caption}>{assessment.completedRedStops} complete red-light {assessment.completedRedStops === 1 ? "stop" : "stops"} confirmed</Text> : null}
    <View style={styles.evidence}>
      <Text style={ui.sectionTitle}>What the video showed</Text>
      <Text style={ui.small}>Video observations. Times start at the round cue.</Text>
      {evidence.slice(0, 40).map((segment, index) => <View key={`${segment.startMs}:${index}`} style={styles.observation}>
        <View style={styles.summaryLine}><Text style={ui.cardName}>{poseNames[segment.posture] ?? "Observation"}</Text>
          <Text style={ui.small}>{(Math.max(0, segment.startMs - context.cueVideoMs) / 1000).toFixed(2)}–{(Math.min(roundMs, segment.endMs - context.cueVideoMs) / 1000).toFixed(2)}s</Text></View>
        <Text style={ui.caption}>{segment.evidence}</Text>
        <Text style={ui.small}>{motionNames[segment.bodyMotion]}{segment.targetRelation !== "not_applicable" ? ` · ${targetNames[segment.targetRelation] ?? "Target unclear"}` : ""}
          {segment.cameraMotion === "moving" ? " · Camera moving" : segment.cameraMotion === "unknown" ? " · Camera motion unclear" : ""}</Text>
        {segment.visibilityLimitations.length ? <Text style={ui.small}>Visibility: {segment.visibilityLimitations.join(" ")}</Text> : null}
      </View>)}
      {evidence.length > 40 ? <Text style={ui.small}>Showing the first 40 observation intervals.</Text> : null}
    </View>
  </>;
}

const styles = StyleSheet.create({
  summaryLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: space.sm },
  result: { alignItems: "center", gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: pastel.butter },
  score: { fontSize: 52, lineHeight: 60, fontWeight: "600", letterSpacing: -1.2, color: text.primary, fontVariant: ["tabular-nums"] },
  denominator: { fontSize: 22, lineHeight: 28, fontWeight: "500", letterSpacing: 0, color: text.secondary },
  coins: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  center: { textAlign: "center" },
  evidence: { gap: space.md },
  observation: { gap: space.sm, padding: space.md, borderRadius: radius.card, backgroundColor: bg.subtle },
});
