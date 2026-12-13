import { memo } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { MapPinIcon } from "phosphor-react-native";

import type { PlannedRoute, Spot } from "./routePlanner";
import type { LatLng } from "./walkRoutes";
import { bg, space, text, type } from "@/constants/design";

type PlannerMapProps = {
  start: LatLng;
  spots: readonly Spot[];
  routes: readonly PlannedRoute[];
  selectedId: string | null;
  pin: LatLng | null;
  bottomInset: number;
  onSelectRoute: (id: string) => void;
  onSelectSpot: (spot: Spot) => void;
  onDropPin: (point: LatLng) => void;
};

// Expo Router imports every route on web. Keep the native map dependency out
// of that bundle and state the unavailable map interactions explicitly.
export const PlannerMap = memo(({ bottomInset }: PlannerMapProps) => {
  const { height } = useWindowDimensions();
  return <View style={[styles.root, { paddingBottom: Math.max(0, Math.min(bottomInset, height - 180)) }]}>
    <MapPinIcon size={24} color={text.secondary} />
    <Text style={styles.title}>Map available in the mobile app</Text>
    <Text style={styles.copy}>Open PAWS on your phone to view the map and drop a pin.</Text>
  </View>;
});

PlannerMap.displayName = "PlannerMap";

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: bg.stage, alignItems: "center", justifyContent: "center", gap: space.sm, paddingTop: 80, paddingHorizontal: space.xxl },
  title: { ...type.cardTitle, color: text.primary, textAlign: "center" },
  copy: { ...type.caption, color: text.secondary, textAlign: "center", maxWidth: 320 },
});
