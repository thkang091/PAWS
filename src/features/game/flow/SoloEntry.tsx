import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { CheckIcon } from "phosphor-react-native";
import { CoinGlyph } from "@/components/ui/StatGlyphs";
import { PressScale } from "@/components/ui/PressScale";
import { SOLO_ENTRY } from "@/config/economy";
import { bg, radius, space, text } from "@/constants/design";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { useWallet } from "@/hooks/useWallet";
import { ui } from "./GameFlowUI";
import type { PlayGameId } from "./gameFlow";
import { hasSoloSilverEntry, setSoloSilverEntry } from "./soloRecording";

function EntryCoins({ silver }: { silver: string }) {
  return <View style={styles.coins}>
    <CoinGlyph size={18} tone="silver" /><Text style={ui.rowTitle}>{silver}</Text>
    <Text style={ui.caption}>→</Text>
    <CoinGlyph size={18} tone="gold" /><Text style={ui.rowTitle}>{SOLO_ENTRY.gold}</Text>
  </View>;
}

/** Before the round: play free, or enter with silver for gold. Off until the player turns it on. */
export function SoloEntryChoice({ gameId }: { gameId: PlayGameId }) {
  const dog = useCurrentDog();
  const balance = useWallet(dog.data?.id).data?.silverBalance ?? 0;
  const [on, setOn] = useState(() => hasSoloSilverEntry(gameId));
  const affordable = balance >= SOLO_ENTRY.silver;
  const selected = on && affordable;
  // A choice made with more silver than is left now must not follow the player into the round.
  useEffect(() => setSoloSilverEntry(gameId, selected), [gameId, selected]);
  return <PressScale accessibilityRole="checkbox" disabled={!affordable}
    accessibilityLabel={`Play for gold. ${SOLO_ENTRY.silver} silver to enter, ${SOLO_ENTRY.gold} gold to win. You have ${balance} silver`}
    accessibilityState={{ checked: selected, disabled: !affordable }} aria-checked={selected}
    onPress={() => setOn(!selected)} style={[ui.choiceRow, selected && ui.choiceSelected, !affordable && styles.unaffordable]}>
    <View style={[ui.checkbox, selected && ui.checkboxOn]}>
      {selected ? <CheckIcon size={14} color={text.primary} weight="bold" /> : null}
    </View>
    <Text style={[ui.rowTitle, ui.flex]}>Play for gold</Text>
    <EntryCoins silver={affordable ? `${SOLO_ENTRY.silver}` : `${balance}/${SOLO_ENTRY.silver}`} />
  </PressScale>;
}

/** On review: this round was entered with silver. */
export function SoloEntrySummary() {
  return <View style={styles.summary} accessible
    accessibilityLabel={`Playing for gold. ${SOLO_ENTRY.silver} silver to enter, ${SOLO_ENTRY.gold} gold to win`}>
    <Text style={[ui.rowTitle, ui.flex]}>Play for gold</Text>
    <EntryCoins silver={`${SOLO_ENTRY.silver}`} />
  </View>;
}

const styles = StyleSheet.create({
  coins: { flexDirection: "row", alignItems: "center", gap: 6 },
  unaffordable: { opacity: 0.55 },
  summary: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: bg.subtle },
});
