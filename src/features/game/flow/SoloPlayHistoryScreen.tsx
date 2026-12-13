import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { CaretRightIcon, FilmStripIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { useAuth } from "@/providers/AuthProvider";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { bg, border, pastel, radius, space, text } from "@/constants/design";
import { GameArt, GameButton, GameGlyph, GameHeading, GameNote, GameScreen, MissingGame, TextAction, ui } from "./GameFlowUI";
import { findPlayGame } from "./gameFlow";
import { getSoloPlayRecord, listSoloPlayRecords, type SoloPlayOwner, type SoloPlayRecord } from "./soloPlayRecords";
import { rememberSoloGameConfig } from "./soloRecording";
import { SoloPlayVideo } from "./SoloPlayVideo";
import { SoloPlaySettings, formatSoloPlayDate } from "./SoloPlaySettings";
import { formatHoldTime } from "./longestHoldPresentation";
import { SoloVideoResult } from "./SoloVideoResult";
import { scoreSoloVideo } from "./soloScore100";

const statusLabel = (record: SoloPlayRecord): string => {
  const score = record.verification ? scoreSoloVideo(record.verification.context, record.verification.assessment) : null;
  if (record.verificationStatus === "verified" && record.scoreMs !== null && score && score.points !== null) {
    return `Verified · ${score.points} / ${score.maximum} · ${record.verification?.assessment.capped ? "at least " : ""}${formatHoldTime(record.scoreMs)}`;
  }
  if (record.verificationStatus === "not_performed" && score?.points === 0) return `Not completed · 0 / ${score.maximum}`;
  return record.verificationStatus === "unclear" ? "Couldn’t verify · no score"
    : record.verificationStatus === "not_performed" ? "Not completed · no score" : "Not verified";
};

export function usePlayOwner() {
  const auth = useAuth();
  const dog = useCurrentDog();
  const loading = auth.isLoading || dog.isLoading;
  const userId = auth.user?.id, dogId = dog.data?.id, dogOwnerId = dog.data?.ownerId;
  const owner = useMemo<SoloPlayOwner | null>(() => !loading && userId && dogId && dogOwnerId === userId
    ? { userId, dogId } : null, [loading, userId, dogId, dogOwnerId]);
  return { owner, loading, ownerKey: owner ? JSON.stringify(owner) : "" };
}

type LoadState<T> = { key: string; phase: "loading" | "ready" | "error"; data: T | null };
function useOwnedRequest<T>(key: string, request: () => Promise<T>) {
  const [retryKey, setRetryKey] = useState(0);
  const [state, setState] = useState<LoadState<T>>({ key: "", phase: "loading", data: null });
  useFocusEffect(useCallback(() => {
    let active = true;
    if (!key) return () => { active = false; };
    setState({ key, phase: "loading", data: null });
    void Promise.resolve().then(request).then(data => {
      if (active) setState({ key, phase: "ready", data });
    }, () => { if (active) setState({ key, phase: "error", data: null }); });
    return () => { active = false; };
  }, [key, request, retryKey]));
  // A scope change hides the previous dog's record before the effect runs.
  return { state: state.key === key ? state : { key, phase: "loading" as const, data: null }, retry: () => setRetryKey(value => value + 1) };
}

function LoadingRecords() {
  return <View style={styles.message} accessibilityLiveRegion="polite"><ActivityIndicator color={text.primary} /><Text style={ui.caption}>Loading play records…</Text></View>;
}

export default function SoloPlayHistoryScreen() {
  const params = useLocalSearchParams<{ gameId?: string }>();
  const filter = typeof params.gameId === "string" ? findPlayGame(params.gameId) : undefined;
  const validFilter = params.gameId === undefined || !!filter && filter.id !== "paws-says";
  const { owner, ownerKey, loading } = usePlayOwner();
  const request = useCallback(() => listSoloPlayRecords(owner!, filter?.id === "paws-says" ? undefined : filter?.id), [owner, filter?.id]);
  const { state, retry } = useOwnedRequest(owner && validFilter ? `${ownerKey}:${filter?.id ?? "all"}` : "", request);
  if (!validFilter) return <MissingGame />;
  return <GameScreen localSolo label="Solo" onBack={() => router.dismissTo("/game/challenge")}>
    <GameHeading title="Play history" description={filter ? filter.title : "Your saved videos, game settings, and checks."} />
    {loading ? <LoadingRecords /> : !owner ? <GameNote>Sign in and choose your dog to see play records on this device.</GameNote>
      : state.phase === "loading" ? <LoadingRecords />
        : state.phase === "error" ? <View style={styles.message} accessibilityRole="alert">
          <Text style={ui.body}>Couldn’t load your play records.</Text><GameButton secondary label="Try again" onPress={retry} />
        </View> : !state.data?.length ? <View style={styles.empty}>
          <GameArt id={filter?.id ?? "longest-sit"} width={156} height={112} />
          <Text style={ui.sectionTitle}>No play records yet</Text>
          <Text style={[ui.caption, styles.center]}>Complete a round, review the video, then save it here.</Text>
          <GameButton label={filter ? "Play this game" : "Pick a game"} onPress={() => filter
            ? router.push({ pathname: "/game/play/[gameId]", params: { gameId: filter.id, mode: "solo" } })
            : router.dismissTo("/game/challenge")} />
        </View> : <>
          <View style={styles.list}>{state.data.map(record => {
            const game = findPlayGame(record.gameId);
            return <PressScale key={record.id} accessibilityRole="button"
              accessibilityLabel={`${game?.title ?? "Solo round"}, ${formatSoloPlayDate(record.recordedAt)}, ${statusLabel(record)}. Open video.`}
              onPress={() => router.push({ pathname: "/game/play-record", params: { recordId: record.id } })} style={styles.record}>
              <View style={styles.icon}><GameGlyph id={record.gameId} size={22} /></View>
              <View style={styles.recordCopy}><Text style={ui.cardName}>{game?.title ?? "Solo round"}</Text>
                <Text style={ui.small}>{formatSoloPlayDate(record.recordedAt)}</Text>
                <Text style={ui.caption}>{statusLabel(record)}</Text>
              </View><CaretRightIcon size={18} color={text.secondary} />
            </PressScale>;
          })}</View>
          <GameNote>Play records are kept on this device.</GameNote>
        </>}
  </GameScreen>;
}

export function SoloPlayRecordScreen() {
  const params = useLocalSearchParams<{ recordId?: string; from?: string }>();
  const recordId = typeof params.recordId === "string" ? params.recordId : "";
  const { owner, ownerKey, loading } = usePlayOwner();
  const request = useCallback(() => getSoloPlayRecord(owner!, recordId), [owner, recordId]);
  const { state, retry } = useOwnedRequest(owner && recordId ? `${ownerKey}:${recordId}` : "", request);
  const record = owner && state.phase === "ready" ? state.data : null;
  const game = record ? findPlayGame(record.gameId) : undefined;
  const history = () => router.dismissTo("/game/history");
  const back = () => {
    if (params.from === "overlay") {
      if (router.canGoBack()) router.back();
      else router.dismissTo("/(tabs)/game");
    } else router.dismissTo(params.from === "game" ? "/(tabs)/game" : "/game/history");
  };
  const playAgain = () => {
    if (!record) return;
    if (record.configuration.gameId !== "longest-sit") rememberSoloGameConfig(record.configuration);
    router.dismissTo({ pathname: "/game/play/[gameId]", params: {
      gameId: record.gameId, mode: "solo", stance: record.configuration.gameId === "longest-sit" ? record.configuration.stance : "sit",
    } });
  };
  return <GameScreen localSolo label={game?.title ?? "Solo"} onBack={back} footer={record ? <>
    <GameButton label="Play again" onPress={playAgain} /><TextAction label="Play history" onPress={history} />
  </> : <GameButton secondary label="Play history" onPress={history} />}>
    {loading ? <LoadingRecords /> : !owner ? <>
      <GameHeading title="Your result" /><GameNote>Sign in and choose your dog to open a record on this device.</GameNote>
    </> : !recordId ? <GameHeading title="No play record selected" />
      : state.phase === "loading" ? <LoadingRecords />
        : state.phase === "error" ? <View style={styles.message} accessibilityRole="alert">
          <GameHeading title="Couldn’t open this record" /><GameButton secondary label="Try again" onPress={retry} />
        </View> : !record ? <GameHeading title="Play record unavailable" description="This record isn’t available for your current dog on this device." />
          : <SoloPlayRecordDetails record={record} />}
  </GameScreen>;
}

/** Shared saved-record presenter. Development preview never loads or saves a file. */
export function SoloPlayRecordDetails({ record, developmentPreview = false }: {
  record: SoloPlayRecord; developmentPreview?: boolean;
}) {
  const preview = __DEV__ && developmentPreview;
  const verification = record.verification;
  return <>
    <GameHeading title={verification ? "Your result" : "Your play record"} description={formatSoloPlayDate(record.recordedAt)} />
    <View style={styles.saved} accessibilityLiveRegion="polite">
      <FilmStripIcon size={20} color={text.primary} /><View style={ui.flex}>
        <Text style={ui.rowTitle}>{preview ? "Example play record" : "Saved on this device"}</Text>
        <Text style={ui.small}>{verification ? "Video, game settings, and Gemini check" : "Video and game settings"}</Text>
      </View>
    </View>
    {preview ? <View style={styles.previewVideo}>
      <FilmStripIcon size={30} color={text.inverse} /><Text style={[ui.body, { color: text.inverse }]}>Development video placeholder</Text>
      <Text style={[ui.small, { color: text.inverse }]}>No video loaded · nothing saved</Text>
    </View> : <SoloPlayVideo key={record.id} uri={record.videoUri} startMs={record.cueVideoMs} />}
    <View style={styles.summary}>
      <Text style={ui.rowTitle}>{record.roundDurationMs / 1000}-second round</Text><Text style={ui.caption}>{statusLabel(record)}</Text>
    </View>
    <SoloPlaySettings configuration={record.configuration} />
    {verification ? <SoloVideoResult verification={verification} />
      : <GameNote>This older play record was saved without a video check. It has no verified score.</GameNote>}
  </>;
}

const styles = StyleSheet.create({
  message: { gap: space.md, alignItems: "center", paddingVertical: space.xl },
  empty: { alignItems: "center", gap: space.lg, paddingVertical: space.xl },
  center: { textAlign: "center" },
  list: { gap: space.md },
  record: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderWidth: 1, borderColor: border.soft, borderRadius: radius.card, backgroundColor: bg.surface },
  recordCopy: { flex: 1, gap: space.xs },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: pastel.butter },
  saved: { flexDirection: "row", alignItems: "center", gap: space.md },
  previewVideo: { height: 280, borderRadius: radius.card, backgroundColor: "#17211B", alignItems: "center", justifyContent: "center", gap: space.md, padding: space.lg },
  summary: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: pastel.butter },
});
