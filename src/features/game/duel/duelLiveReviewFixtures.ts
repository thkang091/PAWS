import { createDuelLiveState, reduceDuelLive, toDuelLiveSnapshot } from "../../../../supabase/functions/_shared/duel-live-rules";
import type { DuelLiveCommand, DuelLiveEnvironment, DuelLiveGame, DuelLiveObservation, DuelLivePose } from "../../../../supabase/functions/_shared/duel-live-contract";

export const REVIEW_HOST = "review-host";
export const REVIEW_FRIEND = "review-friend";
export type DuelLiveReviewScene = "prepare" | "countdown" | "playing" | "handoff" | "second" | "next" | "complete";
const poses: DuelLivePose[] = ["sit", "down", "stand"];

/** Local simulated observations drive the production reducer, with no room, camera or AI calls. */
export function createDuelLiveReview(gameId: DuelLiveGame, scene: DuelLiveReviewScene) {
  let serial = 0;
  const env: DuelLiveEnvironment = { now: 100_000, randomInt: () => 0, id: () => `review-${++serial}` };
  let state = createDuelLiveState({ roomId: "review-room", launchId: "review-launch", gameId,
    hostUserId: REVIEW_HOST, players: [
      { userId: REVIEW_HOST, dogId: "review-dog-host", name: "MJ", slot: 1 },
      { userId: REVIEW_FRIEND, dogId: "review-dog-friend", name: "Your friend", slot: 2 },
    ] }, "dev", env);

  const command = (actor: string, value: DuelLiveCommand) => {
    if (value.action === "dev_observation") env.now = Math.max(env.now + 1000, (state.startsAt ?? env.now) + 100);
    state = reduceDuelLive(state, actor, value, env);
    return state;
  };
  const observeAt = (at: number, observation: DuelLiveObservation) => {
    env.now = at;
    state = reduceDuelLive(state, state.activeUserId, { action: "dev_observation", observation, capturedAtMs: at }, env);
  };
  const prepareActor = (actor: string) => {
    const last = actor === state.activeUserId ? state.internal.chain.at(-1) : state.players.find(p => p.userId === state.activeUserId)?.choice;
    const choice = poses.find(pose => pose !== last)!;
    command(actor, { action: "prepare", ...(gameId === "one-more" ? { choice } : {}) });
  };
  const prepare = () => {
    if (gameId === "pawrange") {
      if (state.phase !== "verifying") command(state.activeUserId, { action: "verify", requestId: `review-check-${++serial}` });
      return;
    }
    if (state.phase === "preparing") prepareActor(state.activeUserId);
    if (!state.initialReady && state.phase === "preparing") prepareActor(state.nextUserId!);
  };
  const advanceCue = () => {
    env.now = Math.max(env.now, (state.startsAt ?? env.now) + 100);
    command(state.activeUserId, { action: "get" });
  };
  const completeTurn = () => {
    if (state.phase === "complete") return;
    if (["inconclusive", "interrupted"].includes(state.phase) && gameId !== "pawrange") command(state.activeUserId, { action: "retry" });
    prepare();
    if (gameId === "one-more") {
      let at = Math.max(env.now + 1000, (state.startsAt ?? env.now) + 100);
      for (const pose of state.config.sequence.slice(state.progress.index)) {
        observeAt(at, { visibility: "clear", posture: pose }); at += 1000;
        observeAt(at, { visibility: "clear", posture: pose }); at += 1000;
      }
    } else if (gameId === "just-right") {
      if (!state.internal.holdStart) observeAt((state.startsAt ?? env.now) - 500, { visibility: "clear", posture: "stand" });
      const start = state.startsAt ?? env.now, seconds = state.config.targetSeconds!;
      let at = Math.max(env.now + 1000, start + 500);
      for (let i = 0; i < seconds; i++, at += 1000) observeAt(at, { visibility: "clear", posture: state.config.stance });
      observeAt(at, { visibility: "clear", posture: "stand" });
      observeAt(at + 1000, { visibility: "clear", posture: "stand" });
    } else {
      const host = state.activeUserId === REVIEW_HOST;
      observeAt(env.now + 1000, { visibility: "clear", posture: "stand", mouthRelation: "held_in_mouth",
        humanSupport: "not_observed", objectDescription: host ? "Soft fabric toy" : "Tennis ball", sizeLower: host ? 3 : 2,
        sizeUpper: host ? 3 : 2, sizeBasis: "object_absolute_estimate" });
    }
  };
  const beginPlaying = () => {
    prepare();
    if (gameId === "one-more") {
      advanceCue(); observeAt(env.now + 1000, { visibility: "clear", posture: state.config.sequence[0] });
    } else if (gameId === "just-right") {
      const cue = state.startsAt!;
      observeAt(cue - 500, { visibility: "clear", posture: "stand" });
      observeAt(cue + 500, { visibility: "clear", posture: state.config.stance });
      observeAt(cue + 1500, { visibility: "clear", posture: state.config.stance });
    }
  };
  if (scene === "countdown") prepare();
  if (scene === "playing") beginPlaying();
  if (scene === "handoff") completeTurn();
  if (scene === "second") { completeTurn(); if (gameId !== "pawrange") beginPlaying(); }
  if (scene === "next") { completeTurn(); completeTurn(); if (gameId !== "pawrange") beginPlaying(); }
  if (scene === "complete") {
    let guard = 0;
    while (state.phase !== "complete" && guard++ < 20) completeTurn();
    if (state.phase !== "complete") throw new Error("Review fixture did not complete");
  }
  return { get state() { return state; }, get now() { return env.now; }, command, prepareActor, advanceCue, completeTurn,
    snapshot: (viewer: string) => toDuelLiveSnapshot(state, viewer, env.now) };
}
