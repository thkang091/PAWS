import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useAuth } from "@/providers/AuthProvider";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { pastel, radius, space, text } from "@/constants/design";
import type { SoloVideoVerification } from "@/features/dog-perception/videoReceipt";
import { GameButton, GameHeading, GameNote, GameScreen, MissingGame, TextAction, ui } from "./GameFlowUI";
import { SoloPlayVideo, type SoloPlayVideoState } from "./SoloPlayVideo";
import { SoloVideoResult } from "./SoloVideoResult";
import { getSoloSitTestVideo, verifySoloSitTest } from "./soloSitTest";

type Phase = "idle" | "preparing" | "uploading" | "checking" | "cancelling";
type TestVideo = Awaited<ReturnType<typeof getSoloSitTestVideo>>;

export default function SoloSitTestScreen() {
  return __DEV__ ? <SitTestContent /> : <MissingGame />;
}

function SitTestContent() {
  const auth = useAuth();
  const dog = useCurrentDog();
  const identityLoading = auth.isLoading || dog.isLoading;
  const userId = auth.user?.id;
  const dogId = dog.data?.id;
  const ownerKey = !identityLoading && userId && dogId && dog.data?.ownerId === userId
    ? JSON.stringify([userId, dogId]) : "";
  const [source, setSource] = useState<TestVideo | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [video, setVideo] = useState<SoloPlayVideoState>({ ready: false, durationMs: 0 });
  const [phase, setPhase] = useState<Phase>("idle");
  const [checkError, setCheckError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ownerKey: string; verification: SoloVideoVerification } | null>(null);
  const mounted = useRef(false);
  const focused = useRef(false);
  const working = useRef(false);
  const generation = useRef(0);
  const currentOwner = useRef(ownerKey);
  currentOwner.current = ownerKey;
  const busy = phase !== "idle";
  const verification = result?.ownerKey === ownerKey ? result.verification : null;

  const invalidate = useCallback(() => {
    generation.current++;
    if (mounted.current && working.current) setPhase("cancelling");
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; generation.current++; };
  }, []);
  useEffect(() => {
    invalidate(); setResult(null); setCheckError(null);
  }, [ownerKey, invalidate]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    const subscription = AppState.addEventListener("change", state => { if (state !== "active") invalidate(); });
    return () => { focused.current = false; invalidate(); subscription.remove(); };
  }, [invalidate]));
  useEffect(() => {
    let active = true;
    setSource(null); setSourceError(null); setVideo({ ready: false, durationMs: 0 });
    void getSoloSitTestVideo().then(value => {
      if (active) setSource(value);
    }).catch(failure => {
      if (active) setSourceError(failure instanceof Error ? failure.message : "Couldn’t load the test video. Try again.");
    });
    return () => { active = false; };
  }, [loadAttempt]);

  const runCheck = async () => {
    if (!ownerKey || !userId || !dogId || !source || !video.ready || working.current || !focused.current ||
      (AppState.currentState !== null && AppState.currentState !== "active")) return;
    const operation = ++generation.current;
    const submittedOwner = ownerKey;
    const isCurrent = () => mounted.current && focused.current && generation.current === operation &&
      currentOwner.current === submittedOwner && (AppState.currentState === null || AppState.currentState === "active");
    working.current = true;
    setPhase("preparing"); setCheckError(null); setResult(null);
    try {
      const receipt = await verifySoloSitTest({ owner: { userId, dogId }, isCurrent,
        onProgress: stage => { if (isCurrent()) setPhase(stage); },
      });
      if (isCurrent()) setResult({ ownerKey: submittedOwner, verification: receipt });
    } catch (failure) {
      if (isCurrent()) setCheckError(failure instanceof Error ? failure.message : "Couldn’t check this video. Try again.");
    } finally {
      working.current = false;
      if (mounted.current) setPhase("idle");
    }
  };
  const leave = () => { invalidate(); router.dismissTo("/game/challenge"); };
  const phaseCopy = phase === "preparing" ? "Preparing test video…" : phase === "uploading" ? "Sending test video…"
    : phase === "checking" ? "Checking the Sit round…" : "Cancelling check…";

  return <GameScreen label="Sit test" onBack={leave} aboutContent={{ title: "Sit video test",
    description: "This edited clip repeats 2.5 seconds of Sit footage eight times. Run check sends it to Gemini and displays the actual assessment and observations. Internet is required. The test does not save a personal play record." }} footer={<>
    <GameButton label={busy ? phaseCopy : verification ? "Check complete" : "Run check"}
      disabled={!ownerKey || !source || !video.ready || busy || verification !== null} onPress={runCheck} />
    {busy ? <GameButton secondary label="Cancel check" disabled={phase === "cancelling"} onPress={() => {
      invalidate(); setCheckError("Check cancelled. You can run it again.");
    }} /> : null}
  </>}>
    <GameHeading eyebrow="Development test" title="20-second Sit test"
      description="Watch the test clip, then see what the video check actually finds." />
    <View style={styles.sourceNote}>
      <Text style={ui.rowTitle}>Edited test footage</Text>
      <Text style={ui.caption}>A 2.5-second Sit clip repeated 8 times. This is a playback and verification test, not a continuous 20-second recording.</Text>
      <Text style={ui.small}>The result comes from a Gemini video check. Nothing is added to your dog’s play history.</Text>
    </View>
    {source ? <SoloPlayVideo key={`${source.uri}:${loadAttempt}`} uri={source.uri} busy={busy} sourceLabel="Edited test clip" onState={setVideo} />
      : sourceError ? <View style={styles.message} accessibilityRole="alert"><Text style={ui.body}>{sourceError}</Text>
        <GameButton secondary label="Reload test video" disabled={busy} onPress={() => setLoadAttempt(value => value + 1)} /></View>
        : <View style={ui.row}><ActivityIndicator color={text.primary} accessibilityLabel="Loading test video" /><Text style={ui.caption}>Loading test video…</Text></View>}
    {identityLoading ? <GameNote>Checking your account and dog…</GameNote>
      : !userId ? <><GameNote>Sign in to your existing PAWS account before running this check.</GameNote>
        <TextAction label="Open account" onPress={() => router.push("/account/link")} /></>
        : !ownerKey ? <><GameNote>{dog.isError ? "Couldn’t load your current dog. Try loading it again." : "Choose your dog in your profile before running this check."}</GameNote>
          {dog.isError ? <GameButton secondary label="Reload dog" onPress={() => { void dog.refetch(); }} /> : null}
          <TextAction label="Open profile" onPress={() => router.push("/(tabs)/profile")} /></>
          : <Text style={ui.small}>Using your current account and {dog.data?.name ?? "dog"} for this test only.</Text>}
    <GameNote>Run check sends this test video to Gemini. Internet is required, and checking may take a minute.</GameNote>
    {busy ? <View style={ui.row} accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}>
      <ActivityIndicator color={text.primary} /><Text style={ui.caption}>{phaseCopy}</Text>
    </View> : null}
    {checkError ? <View accessibilityRole="alert"><Text style={ui.body}>{checkError}</Text></View> : null}
    {verification ? <>
      <Text style={ui.sectionTitle}>Actual test result</Text>
      <Text style={ui.small}>Checked {new Date(verification.assessedAt).toLocaleString()} · {(verification.latencyMs / 1000).toFixed(1)}s response</Text>
      <SoloVideoResult verification={verification} showStatus />
    </> : null}
  </GameScreen>;
}

const styles = StyleSheet.create({
  sourceNote: { gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: pastel.sky },
  message: { gap: space.md },
});
