import { useCallback, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown, useReducedMotion } from "react-native-reanimated";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { CaretRightIcon, FilmStripIcon, PackageIcon, SealCheckIcon, TimerIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { accent, bg, border, motion, pastel, radius, space, text, type } from "@/constants/design";
import { SOLO_GAMES, findPlayGame, gameForMode, modeLabel, parsePlayLocation, parsePlayMode, type PlayGame } from "./gameFlow";
import { play, playType } from "@/features/game/look";
import { useSoloProgress } from "./useSoloProgress";
import { soloRecordPoints, type SoloGameProgress } from "./soloProgress";
import type { SoloPlayGameId, SoloPlayRecord } from "./soloPlayRecords";
import { formatSoloPlayDate } from "./SoloPlaySettings";
import { CameraStage, ChoiceRow, GameArt, GameButton, GameGlyph, GameHeading, GameScreen, MissingGame, TextAction, gameTint, ui } from "./GameFlowUI";

export function useGameFlowParams() {
  const params = useLocalSearchParams<{ gameId?: string; mode?: string; location?: string; target?: string; stance?: string; elapsed?: string; outcome?: string; recordingId?: string }>();
  const mode = parsePlayMode(params.mode);
  const location = parsePlayLocation(params.location);
  const game = gameForMode(mode, params.gameId);
  return { params, mode, location, game, routeParams: { gameId: game?.id ?? "", mode, location, target: params.target === "platform" ? "platform" : "mat", stance: params.stance === "down" ? "down" as const : "sit" as const } };
}

export function SoloGamesScreen() {
  const { progress } = useSoloProgress();
  const latest = progress.latest;
  const latestGame = latest ? findPlayGame(latest.gameId) : undefined;
  const latestPoints = latest ? soloRecordPoints(latest) : null;
  const reduceMotion = useReducedMotion();
  const playedGames = SOLO_GAMES.filter(game => progress.byGame[game.id as SoloPlayGameId]?.plays).length;
  return <GameScreen localSolo label="Solo" backLabel="Play" onBack={() => router.dismissTo("/(tabs)/game")}>
    <View style={styles.summary} testID="solo-summary">
      <Stat value={`${progress.weekPlays}`} label="This week" />
      <View style={styles.summaryDivider} />
      <Stat value={progress.best === null ? "–" : `${progress.best}`} label="Best score" />
      <View style={styles.summaryDivider} />
      <Stat value={`${playedGames}/${SOLO_GAMES.length}`} label="Played" />
    </View>

    {latest && latestGame ? <View style={styles.section}>
      <SectionHeader title="Last play" />
      <PressScale accessibilityRole="button" accessibilityLabel={`Last play, ${latestGame.title}, ${formatSoloPlayDate(latest.recordedAt)}. Open video.`}
        onPress={() => router.push({ pathname: "/game/play-record", params: { recordId: latest.id } })} style={styles.recent}>
        <View style={[styles.recentArt, { backgroundColor: gameTint(latestGame.id) }]}><GameArt id={latestGame.id} width={64} height={52} /></View>
        <View style={ui.flex}>
          <Text style={ui.cardName} numberOfLines={1}>{latestGame.title}</Text>
          <Text style={ui.small}>{formatSoloPlayDate(latest.recordedAt)}</Text>
        </View>
        <View style={[styles.scorePill, latestPoints === null && styles.scorePillQuiet]}>
          <Text style={styles.scorePillText}>{latestPoints === null ? recordStatusShort(latest.verificationStatus) : `${latestPoints}`}</Text>
        </View>
        <CaretRightIcon size={18} color={text.secondary} />
      </PressScale>
    </View> : null}

    <View style={styles.section}>
      <SectionHeader title="Games" detail="20-second rounds" />
      <View style={styles.grid}>{SOLO_GAMES.map((game, index) => <Animated.View key={game.id} style={styles.tileSlot}
        entering={reduceMotion ? FadeIn.duration(motion.duration.enter) : FadeInDown.delay(index * 40).duration(motion.duration.enter).easing(motion.easing.out).withInitialValues({ opacity: 0, transform: [{ translateY: 8 }] })}>
        <SoloGameTile game={game} progress={progress.byGame[game.id as SoloPlayGameId]}
          onPress={() => router.push({ pathname: "/game/play/[gameId]", params: { gameId: game.id, mode: "solo" } })} />
      </Animated.View>)}</View>
    </View>

    <PressScale accessibilityRole="button" accessibilityLabel="Play records" onPress={() => router.push("/game/history")} style={styles.linkRow}>
      <View style={styles.linkIcon}><FilmStripIcon size={20} color={text.primary} /></View>
      <View style={ui.flex}><Text style={ui.cardName}>Play records</Text>
        <Text style={ui.small}>{progress.totalPlays ? `${progress.totalPlays} saved on this device` : "Saved videos and AI checks"}</Text></View>
      <CaretRightIcon size={18} color={text.secondary} />
    </PressScale>

    {__DEV__ ? <View style={styles.developmentTest}>
      <Text style={ui.eyebrow}>Development test</Text>
      <Text style={ui.cardName}>20-second Sit test</Text>
      <Text style={ui.small}>Watch the edited test clip, then run a real Gemini check. Nothing is added to play history.</Text>
      <GameButton secondary label="Open Sit test" onPress={() => router.push("/game/sit-test")} />
    </View> : null}
  </GameScreen>;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

const recordStatusShort = (status: SoloPlayRecord["verificationStatus"]) =>
  status === "unclear" ? "Unclear" : status === "not_performed" ? "0" : "Unchecked";

function SectionHeader({ title, detail }: { title: string; detail?: string }) {
  return <View style={styles.sectionHeader}>
    <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
    {detail ? <Text style={ui.small}>{detail}</Text> : null}
  </View>;
}

function Stat({ value, label }: { value: string; label: string }) {
  return <View style={styles.stat}>
    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
    <Text style={ui.small}>{label}</Text>
  </View>;
}

function SoloGameTile({ game, progress, onPress }: { game: PlayGame; progress?: SoloGameProgress; onPress: () => void }) {
  const played = !!progress?.plays;
  return <PressScale accessibilityRole="button"
    accessibilityLabel={`${game.title}. ${game.measure}. ${played ? `Played ${progress!.plays} times${progress!.best !== null ? `, best ${progress!.best} points` : ""}` : "Not played yet"}`}
    onPress={onPress} style={[styles.tile, { backgroundColor: gameTint(game.id) }]}>
    <View style={[styles.tileBadge, !played && styles.tileBadgeNew]}>
      <Text style={[styles.tileBadgeText, !played && styles.tileBadgeTextNew]}>{!played ? "New" : progress!.best === null ? `${progress!.plays}×` : `${progress!.best}`}</Text>
    </View>
    <View style={styles.tileArt}><GameArt id={game.id} width={122} height={100} /></View>
    <View style={styles.tileCopy}>
      <Text style={styles.tileName} numberOfLines={2}>{game.title}</Text>
      <Text style={ui.small} numberOfLines={1}>{game.measure}</Text>
    </View>
  </PressScale>;
}

function Chip({ icon, label }: { icon?: ReactNode; label: string }) {
  return <View style={styles.chip}>{icon}<Text style={styles.chipText} numberOfLines={1}>{label}</Text></View>;
}

export function GameDetailsScreen() {
  const { game, mode, location, routeParams } = useGameFlowParams();
  const { progress } = useSoloProgress();
  if (!game) return <MissingGame />;
  const solo = mode === "solo";
  const mine = solo ? progress.byGame[game.id as SoloPlayGameId] : undefined;
  return <GameScreen localHold={game.id === "longest-sit"} localSolo={solo && game.id !== "longest-sit"} label={modeLabel(mode)} footer={<GameButton label="Set up camera" onPress={() => router.push({ pathname: "/game/prepare", params: routeParams })} />}>
    <View style={[styles.art, { backgroundColor: gameTint(game.id) }]}>
      <View style={styles.artBadge}><GameGlyph id={game.id} size={16} /><Text style={ui.small}>{game.duration}</Text></View>
      <GameArt id={game.id} width={224} height={160} />
    </View>
    <View style={styles.titleBlock}>
      <GameHeading eyebrow={game.subtitle} title={game.title} description={game.description} />
      <View style={styles.chips}>
        <Chip icon={<GameGlyph id={game.id} size={13} />} label={game.measure} />
        <Chip icon={<PackageIcon size={13} color={text.primary} />} label={game.equipment} />
        {!solo ? <Chip label={location === "remote" ? "Remote" : "Same place"} /> : null}
      </View>
    </View>

    {solo ? <View style={styles.bestCard} testID="solo-game-best">
      <View style={styles.bestItem}><Text style={styles.bestValue}>{mine?.best ?? "–"}</Text><Text style={ui.small}>Best score</Text></View>
      <View style={styles.bestDivider} />
      <View style={styles.bestItem}><Text style={styles.bestValue}>{mine?.plays ?? 0}</Text><Text style={ui.small}>Plays</Text></View>
      <View style={styles.bestDivider} />
      <View style={styles.bestItem}><Text style={styles.bestValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{mine?.lastAt ? shortDate(mine.lastAt) : "–"}</Text><Text style={ui.small}>Last played</Text></View>
    </View> : null}

    <View style={styles.rules}><Text style={ui.sectionTitle}>How to play</Text>
      {game.steps.map((step, index) => <View key={step} style={styles.step}>
        <View style={styles.numberDisc}><Text style={styles.number}>{index + 1}</Text></View><Text style={[ui.body, styles.stepCopy]}>{step}</Text>
      </View>)}
    </View>

    {solo ? <View style={styles.scoringNote}>
      <SealCheckIcon size={18} color={text.primary} weight="fill" />
      <View style={ui.flex}><Text style={ui.rowTitle}>How it’s scored</Text>
        <Text style={ui.small}>Record all 20 seconds. AI checks the video and gives up to 100 points. Stopping early discards the round.</Text></View>
    </View> : null}
    {solo && mine?.plays ? <TextAction label="See this game’s records" onPress={() => router.push({ pathname: "/game/history", params: { gameId: game.id } })} /> : null}
  </GameScreen>;
}

export function GamePreparationScreen() {
  const { game, mode, routeParams } = useGameFlowParams();
  const [checked, setChecked] = useState<string[]>([]);
  const [target, setTarget] = useState(routeParams.target);
  useFocusEffect(useCallback(() => { setChecked([]); }, []));
  if (!game) return <MissingGame />;
  const checks = ["Dog in view", "Space clear", "Ready to begin"];
  return <GameScreen label={game.title} progress={{ current: 1, total: 4 }} footer={<GameButton label="Start round" disabled={checked.length !== checks.length}
    onPress={() => router.push({ pathname: "/game/session", params: { ...routeParams, target } })} />}>
    <GameHeading title="Ready to play?" description="Film from the front, slightly above. Keep the whole body in view." />
    <CameraStage compact />
    {game.id === "spot-sprint" ? <View style={styles.targetBlock}>
      <Text style={ui.cardName}>Choose your target</Text>
      <View style={styles.targets} accessibilityRole="radiogroup" accessibilityLabel="Target type">
        <View style={ui.flex}><ChoiceRow title="Mat" role="radio" selected={target === "mat"} onPress={() => setTarget("mat")} /></View>
        <View style={ui.flex}><ChoiceRow title="Low platform" role="radio" selected={target === "platform"} onPress={() => setTarget("platform")} /></View>
      </View>
      <Text style={ui.small}>{mode === "tournament" ? "Match the target type and starting distance for every player." : "Keep the target and the route in frame."}</Text>
    </View> : null}
    <View style={styles.checks}><View style={styles.checksHeading}><Text style={ui.cardName}>Quick check</Text><Text style={ui.small}>{checked.length} of {checks.length}</Text></View>{checks.map(check => <View key={check}>
      <ChoiceRow title={check} selected={checked.includes(check)} onPress={() => setChecked(current => current.includes(check) ? current.filter(item => item !== check) : [...current, check])} />
    </View>)}</View>
    <View style={ui.row}><TimerIcon size={16} color={text.secondary} /><Text style={[ui.small, ui.flex]}>You’ll have 3 seconds before the first cue.</Text></View>
  </GameScreen>;
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.sm },
  sectionTitle: playType.section,
  summary: { flexDirection: "row", alignItems: "center", paddingVertical: space.lg, borderRadius: 20, borderWidth: 1, borderColor: play.line, backgroundColor: play.card },
  summaryDivider: { width: 1, height: 36, backgroundColor: play.line },
  stat: { flex: 1, minWidth: 0, alignItems: "center", gap: 2 },
  statValue: { fontSize: 22, lineHeight: 27, fontWeight: "800", letterSpacing: -0.4, color: text.primary },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  recent: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: 20, borderWidth: 1, borderColor: play.line, backgroundColor: play.card },
  recentArt: { width: 64, height: 56, borderRadius: 16, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  scorePill: { minWidth: 44, height: 32, paddingHorizontal: space.sm, borderRadius: radius.pill, backgroundColor: play.modeTint.solo, alignItems: "center", justifyContent: "center" },
  scorePillQuiet: { backgroundColor: play.track },
  scorePillText: { ...type.caption, fontWeight: "800", color: text.primary },
  tileSlot: { flexBasis: "46%", flexGrow: 1 },
  tile: { flex: 1, minHeight: 206, borderRadius: 22, padding: space.md, gap: space.sm },
  tileBadge: { position: "absolute", top: 10, right: 10, zIndex: 1, minWidth: 30, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 10, backgroundColor: play.card, alignItems: "center" },
  tileBadgeNew: { backgroundColor: text.primary },
  tileBadgeText: { fontSize: 11, lineHeight: 14, fontWeight: "800", letterSpacing: 0.2, color: text.primary },
  tileBadgeTextNew: { color: "#FFFFFF" },
  tileArt: { alignItems: "center", paddingTop: space.md },
  tileCopy: { marginTop: "auto", gap: 2 },
  tileName: { fontSize: 15.5, lineHeight: 19, fontWeight: "800", letterSpacing: -0.2, color: text.primary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, flexShrink: 1 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: play.card, borderWidth: 1, borderColor: play.line, maxWidth: "100%" },
  chipText: { ...type.caption, color: text.primary, fontWeight: "600", flexShrink: 1 },
  linkRow: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: 20, borderWidth: 1, borderColor: play.line, backgroundColor: play.card },
  linkIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: play.modeTint.solo, alignItems: "center", justifyContent: "center" },
  titleBlock: { gap: space.md },
  bestCard: { flexDirection: "row", alignItems: "center", paddingVertical: space.lg, paddingHorizontal: space.md, borderRadius: 20, borderWidth: 1, borderColor: play.line, backgroundColor: play.card },
  bestItem: { flex: 1, minWidth: 0, alignItems: "center", gap: 2 },
  bestValue: { fontSize: 22, lineHeight: 27, fontWeight: "800", letterSpacing: -0.4, color: text.primary },
  bestDivider: { width: 1, height: 32, backgroundColor: play.line },
  scoringNote: { flexDirection: "row", alignItems: "flex-start", gap: space.md, padding: space.lg, borderRadius: 20, borderWidth: 1, borderColor: play.line, backgroundColor: play.card },
  developmentTest: { gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: pastel.sky },
  art: { alignItems: "center", paddingTop: 24, paddingBottom: 4, borderRadius: 26, overflow: "hidden" },
  artBadge: { position: "absolute", top: 12, left: 12, flexDirection: "row", gap: 6, alignItems: "center", backgroundColor: "rgba(255,255,255,0.82)", paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill },
  rules: { gap: space.md },
  step: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  numberDisc: { width: 28, height: 28, borderRadius: radius.pill, backgroundColor: play.track, alignItems: "center", justifyContent: "center" },
  number: { ...type.caption, color: text.primary, fontWeight: "800" },
  stepCopy: { flex: 1, paddingTop: 3 },
  targetBlock: { gap: space.sm },
  targets: { flexDirection: "row", gap: space.sm },
  checks: { gap: space.sm },
  checksHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.xs },
});
