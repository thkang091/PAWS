import { useCallback, useEffect, useState } from "react";
import { Text } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { GameButton, GameHeading, GameScreen, MissingGame, ui } from "@/features/game/flow/GameFlowUI";
import type { SoloSubmissionNoticePhase } from "@/features/game/flow/SoloSubmissionNotice";
import { SoloSubmissionSent } from "@/features/game/flow/SoloSubmissionSent";
import { clearSoloSubmissionPreview, showSoloSubmissionPreview } from "@/features/game/flow/soloSubmissionPreview";
import { useSoloSubmissionHandoff } from "@/features/game/flow/useSoloSubmissionHandoff";

const phases: readonly string[] = ["preparing", "uploading", "analyzing", "saving", "ready", "error"];

/** Explicit display preview can follow navigation; it never creates a real job. */
export default function SubmissionDevelopmentScreen() {
  const { stage, opened, handoff } = useLocalSearchParams<{ stage?: string; opened?: string; handoff?: string }>();
  const [sending, setSending] = useState(false);
  const valid = typeof stage === "string" && (stage === "sent" || phases.includes(stage));
  const leave = useCallback(() => router.dismissTo("/(tabs)/game"), []);
  useSoloSubmissionHandoff(sending, __DEV__ && valid && handoff === "1", leave);
  useEffect(() => {
    if (!__DEV__ || !valid) return;
    if (stage === "sent") clearSoloSubmissionPreview();
    else showSoloSubmissionPreview(stage as SoloSubmissionNoticePhase);
    // Intentionally persists while navigating; the labelled preview has a close control.
  }, [stage, valid]);
  if (!__DEV__ || !valid) return <MissingGame />;
  return <GameScreen label="Submission preview" footer={<GameButton secondary label="Close preview" onPress={clearSoloSubmissionPreview} />}>
    <GameHeading title={stage === "sent" ? "Review your round" : opened === "1" ? "Preview result selected" : "Floating dog preview"} />
    {handoff === "1" ? <GameButton label="Preview sending" onPress={() => {
      showSoloSubmissionPreview("uploading"); setSending(true);
    }} /> : null}
    <GameButton secondary label="Go to Game" onPress={() => router.navigate("/(tabs)/game")} />
    <GameButton secondary label="Go to Care" onPress={() => router.navigate("/(tabs)/care")} />
    <GameButton secondary label="Go to Profile" onPress={() => router.navigate("/(tabs)/profile")} />
    {stage === "sent" ? <SoloSubmissionSent /> : <Text style={ui.caption}>The dog stays at the right edge as you move between pages. This is a display preview; no video is uploaded and no result is saved.</Text>}
    <Text style={ui.small}>Display preview — no upload or saved result.</Text>
  </GameScreen>;
}
