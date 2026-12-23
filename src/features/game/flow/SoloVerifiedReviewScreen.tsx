import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, BackHandler, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useVideoPlayer, VideoView, type VideoPlayerStatus } from "expo-video";
import { CheckIcon, ClockIcon, FilmStripIcon } from "phosphor-react-native";

import { nativeDogPoseProvider } from "../../dog-perception/native";
import type { DogPoseAnalysis } from "../../dog-perception/types";
import { accent, bg, border, pastel, radius, space, text, type } from "@/constants/design";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { useAuth } from "@/providers/AuthProvider";
import { GameButton, GameHeading, GameNote, GameScreen, TextAction, ui } from "./GameFlowUI";
import { formatGameTime, type PlayGame } from "./gameFlow";
import { saveSoloGameRecord } from "./soloGameRecords";
import { formatHoldTime } from "./longestHoldPresentation";
import { isSoloGameConfig, verifySoloGame, type SoloGameVerification } from "./soloGameVerification";
import { discardSoloRecording, rememberSoloGameConfig, type SoloRecording } from "./soloRecording";
import { isCompleteSoloRound } from "./soloRoundCompletion";
import type { useGameFlowParams } from "./SoloScreens";

type SaveResult = Awaited<ReturnType<typeof saveSoloGameRecord>>;
type Phase = "idle" | "checking" | "saving" | "complete" | "error";
type ReviewError = { kind: "check" | "save"; message: string };

export default function SoloVerifiedReviewScreen({ game, recording, routeParams }: {
  game: PlayGame;
  recording: SoloRecording;
  routeParams: ReturnType<typeof useGameFlowParams>["routeParams"];
}) {
  const auth = useAuth();
  const dog = useCurrentDog();
  const capture = recording.solo;
  const player = useVideoPlayer(recording.uri, value => {
    value.loop = false;
    value.allowsExternalPlayback = false;
  });
  const [status, setStatus] = useState<VideoPlayerStatus>(player.status);
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [duration, setDuration] = useState(recording.durationSeconds);
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<SoloGameVerification | null>(null);
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const [error, setError] = useState<ReviewError | null>(null);
  const focused = useRef(false);
  const generation = useRef(0);
  const working = useRef(false);
  const verified = useRef<SoloGameVerification | null>(null);
  const extraction = useRef<Promise<DogPoseAnalysis> | null>(null);
  const discardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const capturedDateValid = !!capture && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(capture.recordedAt) &&
    Number.isFinite(Date.parse(capture.recordedAt)) && new Date(capture.recordedAt).toISOString() === capture.recordedAt;
  const metadataValid = !!capture && capture.captureSource === "expo-camera-paws-v1" &&
    isSoloGameConfig(capture.config) && capture.config.gameId === game.id &&
    Number.isFinite(capture.cueVideoMs) && capture.cueVideoMs >= 0 &&
    Number.isFinite(capture.cueUncertaintyMs) && capture.cueUncertaintyMs >= 0 &&
    isCompleteSoloRound(capture) &&
    !!capture.userId && !!capture.dogId && capturedDateValid;
  const identityLoading = auth.isLoading || dog.isLoading;
  const scopeMatches = metadataValid && !identityLoading && auth.user?.id === capture.userId &&
    dog.data?.id === capture.dogId && dog.data?.ownerId === capture.userId;
  // Async extraction and storage must read the latest identity, not the submit closure.
  const current = useRef({ scopeMatches, recordingId: recording.id });
  current.current = { scopeMatches, recordingId: recording.id };
  const busy = phase === "checking" || phase === "saving";
  const playbackFailed = status === "error" || loadTimedOut;
  const metricLabel = game.id === "trick-combo" ? "Combo time" : game.id === "spot-sprint" ? "Time in the target" : "Finish time";
  const shownResult = scopeMatches ? result : null;
  const shownSaved = scopeMatches ? saved : null;

  const pause = useCallback(() => {
    try { player.pause(); } catch { /* The native player may already be released. */ }
  }, [player]);
  const cancelPending = useCallback(() => {
    generation.current += 1;
    working.current = false;
  }, []);
  const leave = useCallback(() => {
    cancelPending();
    pause();
    router.dismissTo("/game/challenge");
  }, [cancelPending, pause]);

  useEffect(() => {
    setStatus(player.status);
    if (Number.isFinite(player.duration) && player.duration > 0) setDuration(player.duration);
    const statusListener = player.addListener("statusChange", event => setStatus(event.status));
    const sourceListener = player.addListener("sourceLoad", event => {
      if (Number.isFinite(event.duration) && event.duration > 0) setDuration(event.duration);
    });
    return () => { statusListener.remove(); sourceListener.remove(); };
  }, [player]);

  useEffect(() => {
    if (status === "readyToPlay") { setLoadTimedOut(false); return; }
    if (status === "error") return;
    const timeout = setTimeout(() => setLoadTimedOut(true), 15000);
    return () => clearTimeout(timeout);
  }, [status, reloadKey]);

  useEffect(() => {
    if (scopeMatches) return;
    cancelPending();
    setPhase("idle");
    setError(null);
    setResult(null);
    setSaved(null);
  }, [cancelPending, scopeMatches]);

  useEffect(() => {
    if (discardTimer.current !== null) clearTimeout(discardTimer.current);
    return () => {
      cancelPending();
      // Release VideoView and let an in-flight native reader close before
      // deleting this screen's capture. Strict Mode can cancel this deferred cleanup.
      discardTimer.current = setTimeout(() => {
        const discard = () => discardSoloRecording(recording.id);
        if (extraction.current) void extraction.current.then(discard, discard);
        else discard();
      }, 0);
    };
  }, [cancelPending, recording.id]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    setPhase(value => value === "checking" || value === "saving" ? "idle" : value);
    const appState = AppState.addEventListener("change", value => {
      if (value === "active") return;
      pause();
      cancelPending();
      setPhase(previous => previous === "checking" || previous === "saving" ? "idle" : previous);
    });
    const hardwareBack = BackHandler.addEventListener("hardwareBackPress", () => { leave(); return true; });
    return () => {
      focused.current = false;
      cancelPending();
      pause();
      appState.remove();
      hardwareBack.remove();
    };
  }, [cancelPending, leave, pause]));

  const retake = () => {
    cancelPending();
    pause();
    if (capture && isSoloGameConfig(capture.config)) rememberSoloGameConfig(capture.config);
    router.dismissTo({ pathname: "/game/prepare", params: routeParams });
  };

  const reloadVideo = async () => {
    if (!focused.current || working.current) return;
    const operation = generation.current;
    setLoadTimedOut(false);
    setStatus("loading");
    setReloadKey(value => value + 1);
    try {
      await player.replaceAsync(recording.uri);
      if (focused.current && generation.current === operation) setStatus(player.status);
    } catch {
      if (focused.current && generation.current === operation) setStatus("error");
    }
  };

  const submit = async () => {
    if (!capture || !metadataValid || !scopeMatches || !focused.current || working.current || saved ||
      (!verified.current && (status !== "readyToPlay" || playbackFailed)) ||
      (AppState.currentState !== null && AppState.currentState !== "active")) return;
    const operation = ++generation.current;
    const isCurrent = () => focused.current && generation.current === operation &&
      current.current.scopeMatches && current.current.recordingId === recording.id &&
      (AppState.currentState === null || AppState.currentState === "active");
    pause();
    working.current = true;
    setError(null);
    setPhase(verified.current ? "saving" : "checking");
    let saving = false;
    try {
      let assessment = verified.current;
      if (!assessment) {
        const supported = await nativeDogPoseProvider.isAvailable();
        if (!isCurrent()) return;
        if (!supported) {
          setError({ kind: "check", message: "Game checks need the updated iOS development build." });
          setPhase("error");
          return;
        }
        // Reuse an in-flight extraction if the app briefly left the foreground.
        // Cancellation invalidates its UI/save authority, not the native file read.
        const task = extraction.current ?? nativeDogPoseProvider.extractFromVideo({ videoUri: recording.uri, targetFps: 8 });
        extraction.current = task;
        let analysis: DogPoseAnalysis;
        try { analysis = await task; }
        finally { if (extraction.current === task) extraction.current = null; }
        if (!isCurrent()) return;
        if (!isCompleteSoloRound(capture, analysis.durationMs)) {
          setError({ kind: "check", message: "This video does not contain a complete 20-second round. Retake the round." });
          setPhase("error");
          return;
        }
        assessment = verifySoloGame({
          config: capture.config,
          // Speed metrics keep the earliest native cue timestamp; uncertainty
          // gates observations separately instead of shortening the score.
          cueVideoMs: capture.cueVideoMs,
          cueUncertaintyMs: capture.cueUncertaintyMs,
          endVideoMs: capture.cueVideoMs + capture.elapsedSeconds * 1000,
          analysis,
        });
        setResult(assessment);
        if (assessment.status !== "verified") {
          setPhase("complete");
          return;
        }
        verified.current = assessment;
      }
      if (!isCurrent()) return;
      saving = true;
      setPhase("saving");
      const stored = await saveSoloGameRecord(
        { userId: capture.userId, dogId: capture.dogId },
        { recordingId: recording.id, result: assessment, recordedAt: capture.recordedAt },
        { shouldSave: isCurrent },
      );
      if (!isCurrent()) return;
      setResult(assessment);
      setSaved(stored);
      setPhase("complete");
    } catch {
      if (!isCurrent()) return;
      setError({ kind: saving ? "save" : "check", message: saving
        ? "Couldn’t save this record. Try saving again."
        : "Couldn’t check this video. Try again, or retake the round." });
      setPhase("error");
    } finally {
      if (isCurrent()) working.current = false;
    }
  };

  const canSubmit = scopeMatches && !busy && (!!verified.current || status === "readyToPlay" && !playbackFailed);
  const noScore = shownResult && shownResult.status !== "verified";
  const footer = shownSaved ? <>
    <GameButton label="Play again" onPress={retake} />
    <TextAction label="Back to games" onPress={leave} />
  </> : noScore ? <>
    <GameButton label="Retake round" onPress={retake} />
    <TextAction label="Back to games" onPress={leave} />
  </> : <>
    <GameButton label={busy ? phase === "saving" ? "Saving…" : "Checking round…" : error?.kind === "save" ? "Try saving again" : error ? "Try again" : "Send round"}
      disabled={!canSubmit} onPress={submit} />
    <TextAction label="Retake round" onPress={retake} />
  </>;

  return <GameScreen label={game.title} localSolo onBack={leave} footer={footer}>
    <GameHeading title={shownSaved ? "Your result" : noScore ? "No record saved" : "Review your round"} />
    <View style={styles.clip}>
      <View style={styles.videoFrame}>
        <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={!busy}
          fullscreenOptions={{ enable: false }} allowsPictureInPicture={false} />
        {playbackFailed ? <View style={styles.videoMessage}>
          <FilmStripIcon size={25} color={text.inverse} />
          <Text style={styles.videoMessageText}>Video unavailable</Text>
          <GameButton label="Reload video" secondary disabled={busy} onPress={reloadVideo} />
        </View> : status !== "readyToPlay" ? <View style={styles.videoMessage} pointerEvents="none">
          <ActivityIndicator color={accent.primary} accessibilityLabel="Loading recording" />
        </View> : null}
      </View>
      <View style={styles.clipMeta}>
        <View style={ui.row}><ClockIcon size={16} color={text.secondary} /><Text style={ui.caption}>{formatGameTime(duration)} · {game.title}</Text></View>
        <Text style={ui.small}>On this device</Text>
      </View>
    </View>

    {!metadataValid ? <GameNote>A complete 20-second round is required. Retake the round.</GameNote>
      : !scopeMatches ? <GameNote>{identityLoading ? "Checking your current dog and account…" : "Switch back to the dog and account used for this recording to save it."}</GameNote>
        : busy ? <View style={styles.checking} accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}>
          <ActivityIndicator color={text.primary} />
          <View style={ui.flex}><Text style={ui.cardName}>{phase === "saving" ? "Saving on this device" : "Checking the recorded round"}</Text><Text style={ui.small}>On-device game check</Text></View>
        </View> : shownSaved ? <>
          <View style={styles.resultCard} accessibilityLiveRegion="polite">
            <View style={styles.savedLine}><CheckIcon size={17} color={text.primary} /><Text style={ui.caption}>Saved on this device</Text></View>
            <Text style={ui.caption}>{metricLabel}{shownSaved.record.capped ? " · At least" : ""}</Text>
            <Text style={styles.score}>{formatHoldTime(shownSaved.record.scoreMs)}</Text>
            <Text style={ui.small}>On-device game check</Text>
          </View>
          {shownSaved.record.capped ? <GameNote>This is the longest continuous time observed inside the target during this recording.</GameNote> : null}
        </> : noScore ? <View style={styles.outcomeCard} accessibilityLiveRegion="polite">
          <Text style={ui.sectionTitle}>{shownResult.status === "unclear" ? "Couldn’t verify this round" : "Round not completed"}</Text>
          <Text style={ui.caption}>{shownResult.reason}</Text>
          <Text style={ui.small}>{shownResult.status === "unclear" ? "An unclear view is not a failed action." : "No score was saved for this round."}</Text>
        </View> : <GameNote>The recorded round is checked on your phone. Only a verified result can be saved.</GameNote>}
    {scopeMatches && error ? <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorCard}>
      <Text style={ui.cardName}>{error.kind === "save" ? "Record not saved" : "Check unavailable"}</Text>
      <Text style={ui.caption}>{error.message}</Text>
    </View> : null}
  </GameScreen>;
}

const styles = StyleSheet.create({
  clip: { gap: space.sm },
  videoFrame: { width: "100%", height: 260, borderRadius: radius.card, backgroundColor: "#0E0E0D", overflow: "hidden" },
  video: { width: "100%", height: "100%" },
  videoMessage: { ...StyleSheet.absoluteFill, gap: space.md, alignItems: "center", justifyContent: "center", padding: space.xxl, backgroundColor: "#0E0E0D" },
  videoMessageText: { ...type.supporting, color: text.inverse, textAlign: "center" },
  clipMeta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, flexWrap: "wrap" },
  checking: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: pastel.butter },
  resultCard: { alignItems: "center", gap: space.sm, padding: space.xl, borderRadius: radius.card, backgroundColor: pastel.butter },
  savedLine: { flexDirection: "row", alignItems: "center", gap: space.xs, marginBottom: space.xs },
  score: { ...type.hero, color: text.primary, fontVariant: ["tabular-nums"] },
  outcomeCard: { gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: bg.subtle },
  errorCard: { gap: space.sm, padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: border.default, backgroundColor: pastel.peach },
});


