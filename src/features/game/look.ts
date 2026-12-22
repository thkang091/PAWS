import { accent, pastel, text } from "@/constants/design";

/**
 * The Game tab's look: a warm ground, white cards with a hairline, pastel tints for each game or mode, and yellow only
 * on things you can press. Every Game screen reads its colours and heading sizes from here.
 */
export const play = {
  ground: "#FAF9F6",
  card: "#FFFFFF",
  line: "#EDECE8",
  divider: "#F0EFEB",
  track: "#F0EFEA",
  feature: "#2F2E2B",
  action: accent.deep,
  muted: text.secondary,
  /** The other player's live choice, like another person's cursor in a shared document. */
  friend: "#7B5CD6",
  modeTint: { solo: pastel.mint, duel: pastel.peach, tournament: pastel.sky },
} as const;

export const playType = {
  large: { fontSize: 34, lineHeight: 40, fontWeight: "800", letterSpacing: -0.8, color: text.primary },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.7, color: text.primary },
  section: { fontSize: 21, lineHeight: 26, fontWeight: "800", letterSpacing: -0.4, color: text.primary },
  cardTitle: { fontSize: 17, lineHeight: 21, fontWeight: "800", letterSpacing: -0.2, color: text.primary },
} as const;
