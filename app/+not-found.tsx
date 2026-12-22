import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PawsDog } from "@/components/mascot/PawsDog";
import { PressScale } from "@/components/ui/PressScale";
import { accent, bg, layout, radius, space, text, type } from "@/constants/design";
import { useCurrentDog } from "@/hooks/useCurrentDog";

/** A link that leads nowhere: say so plainly and give one way back into the app. */
export default function NotFoundScreen() {
  const insets = useSafeAreaInsets();
  const dog = useCurrentDog();
  const home = dog.data ? "/(tabs)/train" : "/";

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + space.lg }]}>
      <View style={styles.middle}>
        <PawsDog size={168} pose="unsure" curious />
        <Text style={styles.title} accessibilityRole="header">
          This page isn’t here
        </Text>
        <Text style={styles.body}>The link may be old, or missing a piece.</Text>
      </View>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel="Go to PAWS"
        scaleTo={0.97}
        style={styles.button}
        onPress={() => router.replace(home)}
      >
        <Text style={styles.buttonText}>Go to PAWS</Text>
      </PressScale>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: bg.canvas, paddingHorizontal: layout.gutter },
  middle: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { ...type.sectionTitle, color: text.primary, textAlign: "center", marginTop: space.xl },
  body: { ...type.supporting, color: text.secondary, textAlign: "center", marginTop: space.sm },
  button: {
    minHeight: layout.controlHeight,
    borderRadius: radius.pill,
    backgroundColor: accent.deep,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { ...type.cardTitle, fontWeight: "700", color: text.primary },
});
