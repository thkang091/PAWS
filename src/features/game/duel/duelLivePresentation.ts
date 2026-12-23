import type { DuelLiveRecord, DuelLiveSnapshot } from "../../../../supabase/functions/_shared/duel-live-contract";

const poseName = { sit: "Sit", down: "Down", stand: "Stand" };

/** The current actor's draft is already in the public sequence; it is not their previous move. */
export function oneMoreChoiceContext(s: DuelLiveSnapshot, userId: string) {
  const actor = s.players.find(player => player.userId === s.activeUserId);
  const mine = s.activeUserId === userId;
  const preceding = mine && actor?.choice ? s.config.sequence.slice(0, -1) : s.config.sequence;
  return {
    previousPose: mine ? preceding.at(-1) ?? null : actor?.choice ?? null,
    sequenceOffset: preceding.length,
  };
}
export function sizeLabel(low: number | null, high: number | null): string {
  const bands = ["", "S", "M", "L", "XL"];
  return low && high && Number.isInteger(low) && Number.isInteger(high) && low <= high && bands[low] && bands[high]
    ? low === high ? bands[low] : `${bands[low]}–${bands[high]}` : "—";
}
export function liveRecordLabel(item: DuelLiveRecord): string {
  if (item.status === "skipped") return "Turn skipped";
  if (item.status === "inconclusive") return "Could not compare";
  if (item.kind === "object") return `${item.objectDescription ?? "Object"} · Estimated ${sizeLabel(item.sizeLower, item.sizeUpper)}`;
  if (item.kind === "timing") return item.lowerMs !== null && item.upperMs !== null
    ? `${(item.lowerMs / 1000).toFixed(1)}–${(item.upperMs / 1000).toFixed(1)} sec` : "Waiting for both turns";
  return item.status === "failed" ? "Sequence missed" : `${item.sequenceLength ?? 0} moves completed`;
}

/** One cue, plus a detail only when the player has to know it. A friend's turn just says whose it is. */
export function duelLiveInstruction(s: DuelLiveSnapshot, userId: string, captureFinished = false): { title: string; detail: string | null } {
  const mine = s.activeUserId === userId, me = s.players.find(p => p.userId === userId);
  const actor = s.players.find(p => p.userId === s.activeUserId), active = actor?.name ?? "Your friend";
  if (s.phase === "complete") return { title: s.result?.reason === "unresolved" ? "Could not compare" : s.result?.reason === "tie" ? "It’s a tie" :
    s.result?.winnerIds.includes(userId) ? "You won this game" : `${s.players.find(p => p.userId === s.result?.winnerIds[0])?.name ?? "Your friend"} wins`,
    detail: s.result?.reason === "unresolved" ? "Some attempts could not be checked" : null };
  if (["interrupted", "inconclusive"].includes(s.phase)) return { title: mine ? "Let’s try that again" : `${active} can try again`, detail: s.progress.message };
  if (s.phase === "preparing" && me?.ready) return { title: "Waiting for your friend", detail: null };
  if (s.gameId === "just-right" && (mine || s.phase === "preparing")) {
    const seconds = s.config.targetSeconds === null ? "" : ` ${s.config.targetSeconds} seconds`;
    return s.phase === "playing" && s.progress.index > 0 ? { title: `Hold${seconds}`, detail: null }
      : { title: `${poseName[s.config.stance]}${seconds && ` for${seconds}`}`, detail: "Start standing" };
  }
  if (s.gameId === "one-more" && s.phase === "preparing") return { title: !mine && !actor?.choice ? `${active} is choosing` : "Choose your move", detail: null };
  if (!mine) return { title: `${active}’s turn`, detail: null };
  if (s.gameId === "pawrange") return { title: s.phase !== "verifying" ? "Show the object and your dog’s face" : captureFinished ? "Your dog can relax" : "Hold still", detail: null };
  const pose = s.phase === "playing" ? s.config.sequence[Math.min(s.progress.index, s.config.sequence.length - 1)] : undefined;
  return { title: pose ? poseName[pose] : "Your turn", detail: null };
}

export function bestObjectLabel(s: DuelLiveSnapshot, userId: string): string {
  const records = s.records.filter(r => r.userId === userId && r.kind === "object" && r.status === "valid");
  if (!records.length) return "—";
  return sizeLabel(Math.max(...records.map(r => r.sizeLower ?? 0)), Math.max(...records.map(r => r.sizeUpper ?? 0)));
}

/** Only an idle gap or the final screen reveals a complete two-player timing comparison. */
export function completedTimingPair(s: DuelLiveSnapshot): { round: number; rows: { userId: string; name: string; label: string }[] } | null {
  if (s.gameId !== "just-right" || !["preparing", "complete"].includes(s.phase)) return null;
  const rounds = [...new Set(s.records.filter(r => r.kind === "timing").map(r => r.round))].sort((a, b) => b - a);
  for (const round of rounds) {
    const records = s.records.filter(r => r.kind === "timing" && r.round === round);
    if (records.length !== 2 || new Set(records.map(r => r.userId)).size !== 2 ||
      records.some(r => r.status === "valid" && (r.lowerMs === null || r.upperMs === null))) continue;
    return { round, rows: s.players.map(player => {
      const record = records.find(r => r.userId === player.userId);
      return { userId: player.userId, name: player.name, label: record ? liveRecordLabel(record) : "Could not compare" };
    }) };
  }
  return null;
}
