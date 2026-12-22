import { memo, type ReactNode } from "react";
import Svg, { Circle, Ellipse, G, Path, Rect } from "react-native-svg";

import { FOCUS_POSES, type FocusPoseKey } from "@/components/mascot/focusPosePaths";
import { FETCH, FETCH_FRISBEE, FETCH_FRISBEE_FILL } from "@/components/mascot/pawsDogPaths";
import { accent, bg, mascot, pastel } from "@/constants/design";
import type { DuelTurnGameId } from "../duel/duelTurn";

/** The original PAWS dogs, each with the prop that says what its game is about. Drawn on a 120 by 120 board. */
const line = { stroke: mascot.ink, strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function PoseDog({ pose, transform }: { pose: FocusPoseKey; transform: string }) {
  const layers = FOCUS_POSES[pose];
  return <G transform={transform}><G transform={layers.transform}>
    {layers.coat.map((d, index) => <Path key={`coat-${index}`} d={d} fill={mascot.coat} />)}
    {layers.ink.map((d, index) => <Path key={`ink-${index}`} d={d} fill={mascot.ink} />)}
  </G></G>;
}

function PawToken({ x, y }: { x: number; y: number }) {
  return <G transform={`translate(${x} ${y})`}>
    <Circle r={13} fill={bg.canvas} {...line} />
    <Ellipse cy={3.6} rx={4.6} ry={3.8} fill={mascot.ink} />
    <Circle cx={-5.2} cy={-1} r={1.9} fill={mascot.ink} />
    <Circle cx={-1.9} cy={-4} r={1.9} fill={mascot.ink} />
    <Circle cx={1.9} cy={-4} r={1.9} fill={mascot.ink} />
    <Circle cx={5.2} cy={-1} r={1.9} fill={mascot.ink} />
  </G>;
}

/** Two moves done, one more to add. */
const oneMore = <>
  <Path d="M20 32 L58 18 L98 32" fill="none" {...line} strokeDasharray="0.1 6" />
  <PawToken x={20} y={33} />
  <PawToken x={58} y={18} />
  <Circle cx={98} cy={33} r={15} fill={accent.deep} {...line} />
  <Path d="M98 26 V40 M91 33 H105" {...line} strokeWidth={3.6} />
  <PoseDog pose="communication" transform="translate(24 43) scale(.15) translate(-468 -304)" />
</>;

/** Eyes closed, counting to the target on the stopwatch. */
const justRight = <>
  <Path d="M76 6 V11 M69 5 H83 M95 15 L99 11" fill="none" {...line} strokeWidth={3.6} />
  <Circle cx={76} cy={35} r={24} fill={bg.canvas} {...line} />
  <Path d="M76 35 L93.4 25.8 A19.7 19.7 0 0 1 93.4 44.2 Z" fill={accent.deep} />
  <Path d="M76 18 V20.5 M76 49.5 V52 M59 35 H61.5" {...line} strokeWidth={2.4} />
  <Path d="M76 35 H90" {...line} strokeWidth={3.4} />
  <Circle cx={76} cy={35} r={3} fill={mascot.ink} />
  <PoseDog pose="manners" transform="translate(11 57) scale(.137) translate(-270 -272)" />
</>;

/** What the dog carries, measured against a ruler. */
const pawrange = <>
  <G transform="translate(5 14) scale(.0785)"><G transform={FETCH.transform}>
    {FETCH.body.map((d, index) => <Path key={`body-${index}`} d={d} fill={mascot.coat} />)}
    {FETCH_FRISBEE.map((d, index) => <Path key={`object-${index}`} d={d} fill={FETCH_FRISBEE_FILL} />)}
    {FETCH.ink.map((d, index) => <Path key={`ink-${index}`} d={d} fill={mascot.ink} />)}
  </G></G>
  <Path d="M11 66 V88 M53 60 V88" fill="none" {...line} strokeWidth={2.2} strokeDasharray="0.1 5" />
  <Rect x={8} y={91} width={104} height={19} rx={5} fill={bg.canvas} />
  <Path d="M8 96 A5 5 0 0 1 13 91 H53 V110 H13 A5 5 0 0 1 8 105 Z" fill={FETCH_FRISBEE_FILL} />
  <Rect x={8} y={91} width={104} height={19} rx={5} fill="none" {...line} />
  <Path d="M21 92 V98 M32 92 V101 M43 92 V98 M53 92 V101 M64 92 V98 M75 92 V101 M86 92 V98 M97 92 V101" {...line} strokeWidth={2.2} />
</>;

const ART: Record<DuelTurnGameId, ReactNode> = { "one-more": oneMore, "just-right": justRight, pawrange };

export const DUEL_GAME_TINT: Record<DuelTurnGameId, string> = {
  "one-more": pastel.sky, "just-right": pastel.lilac, pawrange: pastel.peach,
};

export const DuelGameArt = memo(({ game, size }: { game: DuelTurnGameId; size: number }) =>
  <Svg width={size} height={size} viewBox="0 0 120 120">{ART[game]}</Svg>);

DuelGameArt.displayName = "DuelGameArt";
