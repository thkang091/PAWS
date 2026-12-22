import { isDuelGameId, isDuelGamePaused, type DuelGameId } from "../duel/duelFlow";

export type DuelPicks = Record<string, DuelGameId>;

/** Reads each player's game pick from Realtime presence. Anything that isn't an available game is ignored. */
export function parseDuelPicks(presence: Record<string, ReadonlyArray<object>>): DuelPicks {
  const picks: DuelPicks = {};
  for (const [userId, entries] of Object.entries(presence)) {
    // A reconnect can briefly leave an older entry in front of the current one.
    const latest = entries[entries.length - 1] as { game?: unknown } | undefined;
    if (isDuelGameId(latest?.game) && !isDuelGamePaused(latest.game)) picks[userId] = latest.game;
  }
  return picks;
}
