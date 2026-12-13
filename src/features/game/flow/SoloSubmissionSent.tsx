import { StyleSheet, Text, View } from "react-native";
import { CheckIcon } from "phosphor-react-native";
import { pastel, radius, space, text } from "@/constants/design";
import { ui } from "./GameFlowUI";

/** Inline acknowledgment of a completed upload; never a separate route or modal. */
export function SoloSubmissionSent() {
  return <View style={styles.confirmation} accessibilityLiveRegion="polite" accessibilityRole="text">
    <View style={styles.icon}><CheckIcon size={28} color={text.primary} weight="bold" /></View>
    <Text style={[ui.sectionTitle, styles.center]}>Your result is sent!</Text>
    <Text style={[ui.caption, styles.center]}>We’ll let you know when it’s ready.</Text>
    <Text style={[ui.small, styles.center]}>Taking you back to games…</Text>
  </View>;
}

const styles = StyleSheet.create({
  confirmation: { alignItems: "center", gap: space.md, paddingHorizontal: space.xl, paddingVertical: space.section, backgroundColor: pastel.mint, borderRadius: radius.card },
  icon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.8)" },
  center: { textAlign: "center" },
});
