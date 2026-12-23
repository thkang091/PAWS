import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, BackHandler, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useAuth } from "@/providers/AuthProvider";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { pastel, radius, space, text } from "@/constants/design";
import { GameButton, GameHeading, GameNote, GameScreen, TextAction, ui } from "./GameFlowUI";
import { SOLO_ROUND_SECONDS, type PlayGame } from "./gameFlow";
import { discardSoloRecording, rememberSoloGameConfig, type SoloRecording } from "./soloRecording";
import { isCompleteSoloRound } from "./soloRoundCompletion";
import type { SoloPlayConfiguration } from "./soloPlayRecords";
import { SoloPlayVideo, type SoloPlayVideoState } from "./SoloPlayVideo";
import { SoloEntrySummary } from "./SoloEntry";
import { SoloPlaySettings } from "./SoloPlaySettings";
import SoloReviewTarget from "./SoloReviewTarget";
import type { SoloVideoTargetReference } from "./soloVideoVerification";
import { useSoloSubmissions } from "./SoloSubmissionProvider";
import { useSoloSubmissionHandoff } from "./useSoloSubmissionHandoff";
import type { useGameFlowParams } from "./SoloScreens";

export default function SoloPlayReviewScreen({ game, recording, routeParams }: {
  game: PlayGame; recording: SoloRecording; routeParams: ReturnType<typeof useGameFlowParams>["routeParams"];
}) {
  const auth = useAuth();
  const dog = useCurrentDog();
  const submissions = useSoloSubmissions();
  const capture = game.id === "longest-sit" ? recording.hold : recording.solo;
  const configuration: SoloPlayConfiguration | undefined = game.id === "longest-sit" && recording.hold
    ? { gameId: "longest-sit", stance: recording.hold.stance } : recording.solo?.config;
  const metadataValid = !!capture && !!configuration && configuration.gameId === game.id &&
    capture.captureSource === "expo-camera-paws-v1" && isCompleteSoloRound(capture) &&
    recording.durationSeconds === SOLO_ROUND_SECONDS && !!capture.userId && !!capture.dogId && Number.isFinite(Date.parse(capture.recordedAt));
  const identityLoading = auth.isLoading || dog.isLoading;
  const scopeMatches = metadataValid && !identityLoading && auth.user?.id === capture.userId &&
    dog.data?.id === capture.dogId && dog.data?.ownerId === capture.userId;
  const [video, setVideo] = useState<SoloPlayVideoState>({ ready: false, durationMs: 0 });
  const [error, setError] = useState<string | null>(null);
  // Rounds from older app builds have no mat position in the video, so the player marks it there.
  const recordedTarget = recording.solo?.targetReference ?? null;
  const [markedTarget, setTargetReference] = useState<SoloVideoTargetReference | null>(null);
  const targetReference = recordedTarget ?? markedTarget;
  const focused = useRef(false);
  const discardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const job = scopeMatches ? submissions.jobs.find(item => item.recordingId === recording.id) : undefined;
  const uploadStarted = job?.uploadStarted === true;
  const busy = !!job && (job.phase !== "error" || uploadStarted);
  const needsTarget = configuration?.gameId === "spot-sprint" || configuration?.gameId === "red-light-green-light";
  const targetReady = !needsTarget || targetReference !== null;
  const completeVideo = video.ready && isCompleteSoloRound(capture, video.durationMs);
  const leave = useCallback(() => router.dismissTo("/(tabs)/game"), []);
  useSoloSubmissionHandoff(uploadStarted, scopeMatches, leave);

  useEffect(() => {
    if (discardTimer.current !== null) clearTimeout(discardTimer.current);
    return () => {
      // Submitted jobs keep their own file lease, even after a new capture.
      discardTimer.current = setTimeout(() => discardSoloRecording(recording.id), 0);
    };
  }, [recording.id]);
  useEffect(() => {
    if (!scopeMatches) {
      setTargetReference(null); setError(null); setVideo({ ready: false, durationMs: 0 });
    }
  }, [scopeMatches]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    const back = BackHandler.addEventListener("hardwareBackPress", () => { leave(); return true; });
    return () => { focused.current = false; back.remove(); };
  }, [leave]));

  const retake = () => {
    if (job) submissions.dismiss(job.id);
    if (scopeMatches && recording.solo) rememberSoloGameConfig(recording.solo.config);
    router.dismissTo({ pathname: "/game/play/[gameId]", params: {
      ...routeParams, stance: scopeMatches ? recording.hold?.stance ?? routeParams.stance : routeParams.stance,
    } });
  };
  const changeTarget = useCallback((value: SoloVideoTargetReference | null) => {
    setError(null); setTargetReference(value);
  }, []);
  const submit = () => {
    if (!capture || !scopeMatches || !completeVideo || !targetReady || busy || !focused.current ||
      (AppState.currentState !== null && AppState.currentState !== "active")) return;
    setError(null);
    try {
      if (job?.phase === "error") submissions.retry(job.id);
      else submissions.submit({ recording, owner: { userId: capture.userId, dogId: capture.dogId },
        videoDurationMs: video.durationMs, ...(targetReference ? { targetReference } : {}),
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t send this round. Your video is still here.");
    }
  };
  const phaseCopy = job?.phase === "preparing" ? "Preparing video…" : "Sending video…";
  const errorMessage = error ?? (job?.phase === "error" && !uploadStarted ? job.error : undefined);

  return <GameScreen localSolo label={game.title} onBack={leave} footer={uploadStarted ? undefined : <>
    <GameButton label={busy ? phaseCopy : job?.phase === "error" ? "Try again" : "Send round"}
      disabled={!scopeMatches || !completeVideo || !targetReady || busy} onPress={submit} />
    {!busy ? <TextAction label="Retake round" onPress={retake} /> : null}
  </>}>
    <GameHeading title="Review your round" />
    {!metadataValid ? <GameNote>A complete 20-second round is required. Retake the round.</GameNote>
      : !scopeMatches ? <GameNote>{identityLoading ? "Checking your dog and account…" : "Switch back to the dog and account used for this recording."}</GameNote>
        : <>
          <SoloPlayVideo uri={recording.uri} startMs={capture!.cueVideoMs} busy={busy} onState={setVideo} />
          <View style={styles.summary}><Text style={ui.rowTitle}>{SOLO_ROUND_SECONDS}-second round</Text></View>
          <SoloPlaySettings configuration={configuration!} />
          {recording.entry ? <SoloEntrySummary /> : null}
          {needsTarget && !recordedTarget && configuration && configuration.targetPolygon && configuration.targetFrameSize
            ? <SoloReviewTarget key={`${recording.id}:${capture!.userId}:${capture!.dogId}`} uri={recording.uri} cueVideoMs={capture!.cueVideoMs}
              originalPolygon={configuration.targetPolygon} originalFrame={configuration.targetFrameSize}
              disabled={!!job} value={targetReference} onChange={changeTarget} /> : null}
          <GameNote>Keep PAWS open. We’ll let you know when your result is ready.</GameNote>
          {video.ready && !completeVideo ? <GameNote>This video is shorter than the complete round. Retake the round.</GameNote> : null}
          {busy ? <View style={ui.row} accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}>
            <ActivityIndicator color={text.primary} /><Text style={ui.caption}>{phaseCopy}</Text></View> : null}
          {errorMessage ? <View accessibilityRole="alert"><Text style={ui.body}>{errorMessage}</Text></View> : null}
        </>}
  </GameScreen>;
}

const styles = StyleSheet.create({
  summary: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, flexWrap: "wrap", padding: space.lg, borderRadius: radius.card, backgroundColor: pastel.butter },
});
