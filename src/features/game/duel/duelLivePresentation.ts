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

export function duelLiveInstruction(s: DuelLiveSnapshot, userId: string): { title: string; detail: string } {
  const mine = s.activeUserId === userId, me = s.players.find(p => p.userId === userId);
  const actor = s.players.find(p => p.userId === s.activeUserId), active = actor?.name ?? "Your friend";
  if (s.phase === "complete") return { title: s.result?.reason === "unresolved" ? "Could not compare" : s.result?.reason === "tie" ? "It’s a tie" :
    s.result?.winnerIds.includes(userId) ? "You won this game" : `${s.players.find(p => p.userId === s.result?.winnerIds[0])?.name ?? "Your friend"} wins`,
    detail: s.result?.reason === "unresolved" ? "Some attempts could not be checked" : s.gameId === "pawrange" ? "Your largest estimated object counts" : "Both players have finished" };
  if (["interrupted", "inconclusive"].includes(s.phase)) return { title: mine ? "Let’s try that again" : `${active} can try again`, detail: s.progress.message ?? "No result was added for this attempt" };
  if (s.phase === "countdown") return { title: mine ? "Your turn" : `${active} is starting`, detail: s.gameId === "just-right"
    ? mine ? `${s.config.targetSeconds} seconds · Start standing, then ask for ${poseName[s.config.stance].toLowerCase()}` : "The timing comparison comes after both turns"
    : "Start after the countdown" };
  if (s.gameId === "pawrange") return s.phase === "verifying" ? { title: mine ? "Checking your object" : `${active} is checking`, detail: "Keep the mouth and object visible until capture finishes" }
    : { title: mine ? "Show what your dog is holding" : `${active}’s turn`, detail: mine ? "Keep the whole object and your dog’s face in view" : "Your camera is ready for your next turn" };
  if (s.gameId === "just-right") {
    if (s.phase === "playing") return !mine ? { title: `Watch ${active}`, detail: "The timing comparison comes after both turns" }
      : s.progress.index === 0 ? { title: `Ask your dog to ${s.config.stance === "down" ? "lie down" : "sit"}`, detail: "Start standing. Count from when your dog takes the pose" }
      : { title: "Hold, then release", detail: `Count to ${s.config.targetSeconds} in your head, then release` };
    return { title: `${s.config.targetSeconds ?? "—"} seconds`, detail: me?.ready ? "You’re ready. Waiting for your friend" : `Start standing. On the cue, ask for ${poseName[s.config.stance].toLowerCase()}` };
  }
  if (s.phase === "playing") return { title: mine ? "Repeat, then add your move" : `Watch ${active}`, detail: mine ? "Keep each pose until its check appears"
    : s.config.sequence.length >= s.config.maxChainLength ? s.setNumber < s.setCount ? "The next set starts after this turn" : "The result follows this turn"
      : me?.ready ? "Your next move is ready" : "Choose the move you’ll add next" };
  if (s.phase === "preparing" && me?.ready) return { title: "Waiting for your friend", detail: "Your move is ready. You’ll start when you’re both ready" };
  if (!mine && !actor?.choice) return { title: `${active} is choosing`, detail: "Choose your next move after theirs appears" };
  return { title: mine ? "Choose your next move" : `Get ready after ${active}`, detail: "Choose a move to add and ready your next turn" };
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
