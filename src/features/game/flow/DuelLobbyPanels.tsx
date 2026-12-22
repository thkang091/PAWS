import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { CaretRightIcon, CheckIcon, CopySimpleIcon, QrCodeIcon, ShareNetworkIcon } from "phosphor-react-native";
import Animated, { FadeIn, FadeOut, useReducedMotion } from "react-native-reanimated";
import QRCode from "react-native-qrcode-svg";

import { PressScale } from "@/components/ui/PressScale";
import { accent, bg, border, layout, motion, radius, space, text, type } from "@/constants/design";
import { GameButton, ui } from "./GameFlowUI";
import { play } from "@/features/game/look";
import { sanitizeRoomCode } from "./duelRoomState";
import { AVAILABLE_DUEL_GAMES, type DuelGameId } from "../duel/duelFlow";
import type { DuelTurnGameId } from "../duel/duelTurn";
import { DUEL_GAME_TINT, DuelGameArt } from "./DuelGameArt";
import { DUEL_GAME_RULES } from "./duelGameRules";
import { PlayroomSheet } from "./PlayroomSheet";

const COPY_FALLBACK = "Touch and hold the code to copy.";

export function RoomInvitePanel({ code, qrSize = 156, compact = false }: {
  code: string;
  qrSize?: number;
  compact?: boolean;
}) {
  const [copyNotice, setCopyNotice] = useState("");
  const [copyFeedbackVersion, setCopyFeedbackVersion] = useState(0);
  const [sharing, setSharing] = useState(false);
  const sharePending = useRef(false);
  const copyRequest = useRef(0);
  const currentCode = useRef(code);
  currentCode.current = code;

  useEffect(() => {
    setCopyNotice("");
    setSharing(false);
    copyRequest.current += 1;
    return () => { copyRequest.current += 1; };
  }, [code]);

  useEffect(() => {
    if (!copyNotice) return;
    const timeout = setTimeout(() => setCopyNotice(""), 2000);
    return () => clearTimeout(timeout);
  }, [copyNotice, copyFeedbackVersion]);

  const showNotice = (notice: string, request: number, value: string) => {
    if (request !== copyRequest.current || value !== currentCode.current) return;
    setCopyNotice(notice);
    setCopyFeedbackVersion(request);
    if (Platform.OS !== "web") AccessibilityInfo.announceForAccessibility(notice);
  };

  const copyCode = async () => {
    const request = ++copyRequest.current;
    const value = code;
    let notice = COPY_FALLBACK;
    try {
      if (Platform.OS === "web") {
        const clipboard = (globalThis as { navigator?: { clipboard?: { writeText: (value: string) => Promise<void> } } }).navigator?.clipboard;
        if (!clipboard?.writeText) throw new Error("Clipboard unavailable");
        await clipboard.writeText(value);
      } else {
        // Loaded only after a native copy tap; older dev builds may lack this module.
        const clipboard = (require("react-native") as { Clipboard?: { setString: (value: string) => void | Promise<void> } }).Clipboard;
        if (!clipboard?.setString) throw new Error("Clipboard unavailable");
        await clipboard.setString(value);
      }
      notice = "Copied";
    } catch {
      // The selectable code remains a native fallback without installing a module.
    }
    showNotice(notice, request, value);
  };

  const shareCode = async () => {
    if (sharePending.current) return;
    const webShare = (globalThis as { navigator?: { share?: (data: { title: string; text: string }) => Promise<void> } }).navigator;
    if (Platform.OS === "web" && !webShare?.share) { await copyCode(); return; }
    sharePending.current = true;
    setSharing(true);
    setCopyNotice("");
    const request = ++copyRequest.current;
    const value = code;
    try {
      const message = `PAWS game code: ${value}`;
      if (Platform.OS === "web") await webShare!.share!({ title: "PAWS", text: message });
      else await Share.share({ message });
    } catch (error) {
      if (!(error && typeof error === "object" && "name" in error && error.name === "AbortError")) {
        showNotice("Couldn’t share. Copy the code.", request, value);
      }
    } finally {
      sharePending.current = false;
      if (request === copyRequest.current && value === currentCode.current) setSharing(false);
    }
  };

  const codeLabel = <Text style={[ui.caption, styles.centeredText]}>Game code</Text>;
  const codeValue = <Text selectable accessibilityLabel={`Game code ${code}`} testID="duel-room-code"
    style={[styles.prominentCode, compact && styles.compactCode]}>{code}</Text>;
  const shareButton = <PressScale accessibilityRole="button" accessibilityLabel="Share game code" accessibilityState={{ disabled: sharing }}
    disabled={sharing} onPress={shareCode} style={styles.iconAction}>
    <ShareNetworkIcon size={20} color={text.primary} />
  </PressScale>;
  const copyButton = <PressScale accessibilityRole="button" accessibilityLabel="Copy game code" accessibilityState={{ disabled: sharing }}
    disabled={sharing} onPress={copyCode} style={styles.iconAction}>
    {copyNotice === "Copied" ? <CheckIcon size={20} color={text.primary} /> : <CopySimpleIcon size={20} color={text.primary} />}
  </PressScale>;
  const feedback = <Text accessibilityLiveRegion="polite" style={[ui.small, styles.feedback]}>{copyNotice}</Text>;
  const qr = <View style={[styles.qrDetails, compact && styles.compactQr]} testID="duel-room-qr" accessible accessibilityLabel={`Room QR for game code ${code}`}>
    <View style={[styles.scanFrame, { width: qrSize, height: qrSize }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <QRCode value={code} size={qrSize} color={text.primary} backgroundColor={bg.canvas}
        quietZone={qrSize * 4 / 21} ecl="M" testID="duel-room-qr-image" />
    </View>
  </View>;

  return <View style={styles.invitePanel}>
    {compact ? <>
      <View style={styles.compactInviteRow} testID="duel-invite-compact">
        <View style={styles.compactCodeGroup}>
          {codeLabel}
          {codeValue}
          <View style={styles.compactActions}>{shareButton}{copyButton}</View>
        </View>
        {qr}
      </View>
      {feedback}
    </> : <>
      {codeLabel}
      <View style={styles.codeRow}>{shareButton}{codeValue}{copyButton}</View>
      {feedback}
      {qr}
    </>}
  </View>;
}

const GAME_INFO: Record<DuelTurnGameId, { line: string; meta: string }> = {
  "one-more": { line: "Repeat the moves, then add one", meta: "2 sets · Take turns" },
  "just-right": { line: "Hold a pose for the target time", meta: "3 rounds · New target each" },
  pawrange: { line: "Hold the largest object to win", meta: "3 turns each · Estimated size" },
};

/** A game's rules, read in a sheet so opening them never touches either player's pick. */
function GameRules({ game }: { game: DuelTurnGameId }) {
  const rules = DUEL_GAME_RULES[game];
  return <>
    <View style={[styles.rulesArt, { backgroundColor: DUEL_GAME_TINT[game] }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <DuelGameArt game={game} size={120} />
    </View>
    <View style={styles.rulesGroup}>
      {rules.steps.map((step, index) => <View key={step} style={styles.ruleRow}>
        <View style={styles.stepBadge}><Text style={styles.stepNumber}>{index + 1}</Text></View>
        <Text style={styles.ruleText}>{step}</Text>
      </View>)}
    </View>
    <View style={styles.winning}>
      <Text accessibilityRole="header" style={styles.rulesHeading}>How to win</Text>
      <Text style={styles.winningText}>{rules.winning}</Text>
    </View>
    <View style={styles.rulesGroup}>
      <Text accessibilityRole="header" style={styles.rulesHeading}>Good to know</Text>
      {rules.notes.map(note => <View key={note} style={styles.ruleRow}>
        <View style={styles.bulletSlot}><View style={styles.bullet} /></View>
        <Text style={styles.noteText}>{note}</Text>
      </View>)}
    </View>
  </>;
}

/**
 * The games page of a room. Both players can tap a game; the host's pick is the one that gets played. Your own pick is
 * the yellow card. The friend's is a purple outline with their name, outside the card, so both read on the same game.
 */
export function GameSelectionPanel({ mine, friendPick, friendName, host, starting, disabled = false, onChoose }: {
  mine: DuelGameId | null;
  friendPick: DuelGameId | null;
  friendName: string;
  host: boolean;
  starting: boolean;
  disabled?: boolean;
  onChoose: (game: DuelGameId) => void;
}) {
  const reduceMotion = useReducedMotion();
  const [rulesId, setRulesId] = useState<DuelGameId | null>(null);
  const rulesGame = AVAILABLE_DUEL_GAMES.find(game => game.id === rulesId);
  // This page stays mounted under the match. An open sheet would cover the camera when the host starts.
  useEffect(() => { if (starting) setRulesId(null); }, [starting]);
  return <View style={styles.gamePanel} testID="duel-game-selection">
    {AVAILABLE_DUEL_GAMES.map(game => {
      const info = GAME_INFO[game.id];
      const picked = mine === game.id, friendPicked = friendPick === game.id;
      const label = [`${game.title}. ${game.subtitle}`, info.line, info.meta, picked ? "Your pick" : "", friendPicked ? `${friendName}’s pick` : ""].filter(Boolean).join(". ");
      return <View key={game.id}>
        <PressScale accessibilityRole="button" accessibilityLabel={label}
          accessibilityHint={host ? "Pick this game for the room" : "Show your host you want this game"} accessibilityState={{ disabled, selected: picked }}
          disabled={disabled} onPress={() => onChoose(game.id)} style={[styles.gameRow, picked && styles.gameRowSelected]}>
          <View style={[styles.gameArt, { backgroundColor: DUEL_GAME_TINT[game.id] }]}>
            <DuelGameArt game={game.id} size={ART_SIZE} />
            {picked ? <View style={styles.pickedBadge}><CheckIcon size={14} color={text.primary} weight="bold" /></View> : null}
          </View>
          <View style={styles.gameText}>
            <View style={styles.gameNames}>
              <Text style={styles.gameName} numberOfLines={1}>{game.title}</Text>
              <Text style={styles.gameSubtitle} numberOfLines={1}>{game.subtitle}</Text>
            </View>
            <Text style={ui.small}>{info.line}</Text>
            <Text style={styles.gameMeta}>{info.meta}</Text>
          </View>
        </PressScale>
        <PressScale accessibilityRole="button" accessibilityLabel={`How to play ${game.title}`} accessibilityHint="Opens the rules. Your pick stays the same"
          testID={`duel-rules-${game.id}`} onPress={() => setRulesId(game.id)} style={styles.rulesLink}>
          <Text style={styles.rulesLinkText}>How to play</Text>
          <CaretRightIcon size={12} color={text.secondary} weight="bold" />
        </PressScale>
        {friendPicked ? <Animated.View pointerEvents="none" style={styles.friendOutline} testID="duel-friend-pick"
          accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          entering={reduceMotion ? undefined : FadeIn.duration(motion.duration.select)} exiting={reduceMotion ? undefined : FadeOut.duration(motion.duration.select)}>
          <View style={styles.friendFlag}><Text style={styles.friendFlagText} numberOfLines={1}>{friendName}</Text></View>
        </Animated.View> : null}
      </View>;
    })}
    <PlayroomSheet visible={!!rulesGame && !starting} rise title={rulesGame ? `${rulesGame.title} ${rulesGame.subtitle}` : ""} onClose={() => setRulesId(null)}>
      {rulesGame ? <GameRules game={rulesGame.id} /> : null}
    </PlayroomSheet>
  </View>;
}

export function JoinGamePanel({ code, error, onCodeChange, onSubmit, onScan, busy = false }: {
  code: string;
  error: string;
  onCodeChange: (value: string) => void;
  onSubmit: () => void;
  onScan: () => void;
  busy?: boolean;
}) {
  return <View style={styles.joinPanel} testID="duel-join-form">
    <View style={styles.joinCard}>
      <Text accessibilityRole="header" style={ui.sectionTitle}>Enter game code</Text>
      <TextInput accessibilityLabel="Game code" accessibilityHint="Enter the 6-character code from your friend"
        placeholder="A1B2C3" placeholderTextColor={text.tertiary}
        value={code} editable={!busy} onChangeText={value => onCodeChange(sanitizeRoomCode(value))}
        autoCapitalize="characters" autoCorrect={false} autoComplete="off" maxLength={6}
        returnKeyType="go" onSubmitEditing={() => { if (!busy) onSubmit(); }} style={[styles.codeInput, !!error && styles.codeInputError]} />
      <Text accessibilityRole={error ? "alert" : undefined} accessibilityLiveRegion="polite" style={error ? styles.error : ui.small}>
        {error || "6 characters from your friend’s lobby."}
      </Text>
    </View>
    <View style={styles.joinDivider}>
      <View style={styles.dividerLine} /><Text style={styles.dividerText}>OR</Text><View style={styles.dividerLine} />
    </View>
    <View style={[styles.joinCard, styles.scanCard]}>
      <View style={styles.scanBadge} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <QrCodeIcon size={30} color={text.primary} weight="light" />
      </View>
      <Text accessibilityRole="header" style={ui.cardName}>Scan a room QR</Text>
      <GameButton label="Scan QR code" secondary disabled={busy} onPress={onScan} style={styles.scanButton} />
    </View>
  </View>;
}

const ART_SIZE = 96;

const styles = StyleSheet.create({
  invitePanel: { gap: 0 },
  compactInviteRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  compactCodeGroup: { flex: 1, minWidth: 0 },
  compactCode: { flex: 0 },
  compactActions: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  compactQr: { marginTop: 0 },
  codeRow: { flexDirection: "row", alignItems: "center", gap: space.xs },
  prominentCode: { ...type.pageTitle, color: text.primary, letterSpacing: 2, flex: 1, minWidth: 0, textAlign: "center" },
  centeredText: { textAlign: "center" },
  feedback: { minHeight: type.caption.lineHeight, textAlign: "center" },
  iconAction: { width: layout.iconButton, height: layout.iconButton, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  qrDetails: { alignItems: "center", marginTop: space.xs },
  scanFrame: { alignItems: "center", justifyContent: "center", backgroundColor: bg.canvas },
  gamePanel: { gap: space.lg },
  gameRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.md, paddingVertical: space.md, borderWidth: 1, borderColor: play.line, borderRadius: 20, backgroundColor: play.card },
  gameRowSelected: { backgroundColor: accent.soft, borderColor: accent.deep },
  gameArt: { width: ART_SIZE, height: ART_SIZE, borderRadius: radius.input },
  pickedBadge: { position: "absolute", top: -6, left: -6, width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: accent.deep },
  // The room below the text belongs to the How to play button, which sits over the card as its own target.
  gameText: { flex: 1, minWidth: 0, gap: space.xs, paddingBottom: layout.iconButton - space.md },
  rulesLink: { position: "absolute", left: space.md + ART_SIZE + space.md, bottom: 0, height: layout.iconButton, paddingRight: space.lg, flexDirection: "row", alignItems: "center", gap: space.xs },
  rulesLinkText: { ...type.caption, fontWeight: "700", color: text.secondary, textDecorationLine: "underline" },
  rulesArt: { alignItems: "center", paddingVertical: space.md, borderRadius: radius.input },
  rulesGroup: { gap: space.md },
  rulesHeading: { fontSize: 16, lineHeight: 20, fontWeight: "800", color: text.primary },
  ruleRow: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  stepBadge: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: play.track },
  stepNumber: { ...type.caption, fontWeight: "800", color: text.primary },
  ruleText: { ...type.body, flex: 1, color: text.primary },
  winning: { gap: space.xs, padding: space.lg, borderRadius: radius.input, backgroundColor: play.ground, borderWidth: 1, borderColor: play.line },
  winningText: { ...type.supporting, color: text.primary },
  bulletSlot: { width: 24, height: type.supporting.lineHeight, alignItems: "center", justifyContent: "center" },
  bullet: { width: 5, height: 5, borderRadius: 3, backgroundColor: text.tertiary },
  noteText: { ...type.supporting, flex: 1, color: text.secondary },
  gameNames: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  gameName: { fontSize: 16, lineHeight: 20, fontWeight: "800", color: text.primary },
  gameSubtitle: { ...type.caption, fontWeight: "700", color: text.secondary, flexShrink: 1 },
  gameMeta: { ...type.caption, fontWeight: "700", color: text.primary },
  friendOutline: { position: "absolute", top: -4, right: -4, bottom: -4, left: -4, borderRadius: 24, borderWidth: 2.5, borderColor: play.friend },
  friendFlag: { position: "absolute", top: -12, right: 18, maxWidth: "60%", paddingHorizontal: 10, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: play.friend },
  friendFlagText: { ...type.caption, fontWeight: "800", color: "#FFFFFF" },
  joinPanel: { gap: space.xl },
  joinCard: { gap: space.lg, padding: space.xl, borderRadius: radius.card, borderWidth: 1, borderColor: border.soft, backgroundColor: bg.canvas },
  joinDivider: { flexDirection: "row", alignItems: "center", gap: space.lg },
  dividerLine: { flex: 1, height: 1, backgroundColor: border.soft },
  dividerText: { ...type.eyebrow, color: text.tertiary },
  scanCard: { alignItems: "center" },
  scanBadge: { width: 60, height: 60, borderRadius: radius.input, backgroundColor: accent.soft, alignItems: "center", justifyContent: "center" },
  scanButton: { alignSelf: "stretch" },
  codeInput: { ...type.pageTitle, color: text.primary, letterSpacing: 4, textAlign: "center", minHeight: 64,
    paddingHorizontal: space.md, paddingVertical: space.md, borderRadius: radius.input, borderWidth: 1, borderColor: border.default, backgroundColor: bg.subtle },
  codeInputError: { borderColor: "#A14937" },
  error: { ...type.supporting, color: "#A14937" },
});
