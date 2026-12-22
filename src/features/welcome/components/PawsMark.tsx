import { StyleSheet, Text, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { text as textColor, type } from "@/constants/design";
import { registerLaunchTarget, useLaunchPending } from "@/features/launch/launchHandoff";
import { Paw } from "@/features/welcome/components/Paw";

export const PawsMark = () => {
  const launching = useLaunchPending();
  const reduceMotion = useReducedMotion();

  return (
    <View style={styles.row}>
      <Text style={styles.word}>PAWS</Text>
      {/* During launch the big paw is on its way here, so this one waits for it. */}
      <View
        ref={registerLaunchTarget}
        collapsable={false}
        style={[styles.paw, launching && !reduceMotion && styles.waiting]}
      >
        <Paw size={16} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  word: {
    ...type.sectionTitle,
    fontSize: 24,
    lineHeight: 26,
    fontWeight: "800",
    letterSpacing: -0.4,
    color: textColor.primary,
  },
  paw: {
    marginLeft: 3,
    marginTop: -2,
  },
  waiting: {
    opacity: 0,
  },
});
