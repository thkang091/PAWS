import { StyleSheet, Text, View } from "react-native";
import Svg, { Polygon } from "react-native-svg";
import { bg, border, radius, space, text } from "@/constants/design";
import { ui } from "./GameFlowUI";
import type { SoloPlayConfiguration } from "./soloPlayRecords";

export function SoloPlaySettings({ configuration }: { configuration: SoloPlayConfiguration }) {
  const gameId = configuration.gameId;
  const points = gameId === "longest-sit" ? undefined : configuration.targetPolygon;
  const label = gameId === "longest-sit" ? "Chosen pose" : gameId === "trick-combo" ? "Your sequence"
    : gameId === "spot-sprint" ? "Your target" : "Your finish area";
  const value = gameId === "longest-sit" ? configuration.stance === "down" ? "Down" : "Sit"
    : gameId === "trick-combo" ? configuration.tricks?.map(trick => trick.charAt(0).toUpperCase() + trick.slice(1)).join(" → ") || "Not available"
      : points?.length === 4 ? "Marked mat" : "Not available";
  return <View style={styles.card}>
    <View style={styles.copy}><Text style={ui.small}>{label}</Text><Text style={ui.cardName}>{value}</Text></View>
    {points?.length === 4 ? <View style={styles.target} accessible accessibilityLabel="The four target corners selected for this round">
      <Svg width={66} height={66} viewBox="0 0 100 100">
        <Polygon points={points.map(point => `${point.x * 100},${point.y * 100}`).join(" ")}
          fill="#E6F3EA" stroke={text.secondary} strokeWidth={2} />
      </Svg>
    </View> : null}
  </View>;
}

export function formatSoloPlayDate(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "Date unavailable";
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: bg.subtle },
  copy: { flex: 1, gap: space.xs },
  target: { width: 68, height: 68, borderWidth: 1, borderColor: border.soft, borderRadius: 10, backgroundColor: bg.surface },
});
