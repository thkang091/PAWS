import { DUEL_LIVE_RULES_VERSION, type DuelLiveCommand, type DuelLiveEnvironment, type DuelLiveFrame,
  type DuelLiveMode, type DuelLiveObservation, type DuelLivePlayer, type DuelLivePose, type DuelLiveRecord,
  type DuelLiveSeed, type DuelLiveSnapshot, type DuelLiveState } from "./duel-live-contract.ts";

const POSES: DuelLivePose[] = ["sit", "down", "stand"];
const READY_TTL = 60_000;
/** The next photo waits for the previous answer, so this must leave room for a slow one (about 3 s). */
const MAX_GAP = 4_000;
/** One More!: the pose a dog starts the turn in is not a miss until this long after the cue. */
export const ONE_MORE_START_GRACE_MS = 5_000;
export const ONE_MORE_BASE_MS = 6_000;
export const ONE_MORE_MOVE_MS = 7_000;
/** Just Right!: errors closer than this split the point. */
export const JUST_RIGHT_MARGIN_MS = 1_000;
/** Photos further apart than this cannot support that margin; their spacing becomes the margin. */
const JUST_RIGHT_SPARSE_MS = 1_500;
const fail = (code: string): never => { throw new Error(`DUEL_LIVE_${code}`); };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const player = (s: DuelLiveState, id: string) => s.players.find(p => p.userId === id) ?? fail("NOT_MEMBER");
const other = (s: DuelLiveState, id: string) => s.players.find(p => p.userId !== id)!;
const active = (s: DuelLiveState) => player(s, s.activeUserId);
const millis = (n: number) => Number.isFinite(n) && n >= 0;
const actorOnly = (s: DuelLiveState, id: string) => { player(s, id); if (s.activeUserId !== id) fail("NOT_YOUR_TURN"); };

function clearEvidence(s: DuelLiveState) {
  Object.assign(s.internal, { epoch: null, lastSeq: -1, seenFrames: [], candidatePose: null,
    candidateCount: 0, previousFrame: null, holdStart: null, holdEnd: null, releaseCount: 0,
    lastTargetAt: null, lastTargetUncertainty: 0, startPose: null, baselineSeen: false, photoGapMs: 0 });
  s.progress = { index: 0, total: s.gameId === "one-more" ? s.internal.chain.length + 1 : 1,
    observedPose: null, status: "waiting", message: null };
}
function refreshConfig(s: DuelLiveState) {
  s.config.sequence = s.gameId === "one-more" ? [...s.internal.chain, ...(active(s).choice ? [active(s).choice!] : [])] : [];
  s.config.targetSeconds = s.gameId === "just-right" ? s.internal.targets[s.roundNumber - 1] : null;
  s.progress.total = s.gameId === "one-more" ? s.internal.chain.length + 1 : 1;
}
function expireReady(s: DuelLiveState, now: number) {
  for (const p of s.players) if (p.ready && now - (s.internal.preparedAt[p.userId] ?? 0) > READY_TTL &&
    (p.userId !== s.activeUserId || s.phase === "preparing")) {
    p.ready = false; delete s.internal.preparedAt[p.userId];
  }
}
function maybeStart(s: DuelLiveState, env: DuelLiveEnvironment) {
  if (s.gameId === "pawrange" || s.phase !== "preparing") return;
  expireReady(s, env.now);
  // The gateway claims this epoch only after the actor's model connection is warm.
  // Queued readiness alone must never spend the next actor's cue/observation time.
  if (s.mode === "ai" && !s.internal.epoch) return;
  if (s.turnNumber === 1 && s.records.length === 0 && !s.players.every(p => p.ready)) return;
  if (!s.initialReady && s.players.every(p => p.ready)) s.initialReady = true;
  if (!s.initialReady || !active(s).ready || s.gameId === "one-more" && !active(s).choice) return;
  refreshConfig(s);
  s.phase = "countdown";
  s.startsAt = env.now + (s.turnNumber === 1 ? 3000 : 1200);
  s.endsAt = s.startsAt + (s.gameId === "one-more" ? ONE_MORE_BASE_MS + ONE_MORE_MOVE_MS * s.config.sequence.length : 20000);
  s.progress.message = null;
}
function newTurn(s: DuelLiveState, userId: string, env: DuelLiveEnvironment, clearReady = false) {
  s.turnId = env.id(); s.activeUserId = userId; s.nextUserId = other(s, userId).userId;
  s.turnNumber += 1; s.phase = "preparing"; s.startsAt = null; s.endsAt = null;
  s.verificationId = null; s.internal.verificationStartedAt = null;
  s.internal.retryCount = 0; s.internal.issuedAt = env.now;
  if (clearReady) for (const p of s.players) { p.ready = false; p.choice = null; }
  clearEvidence(s); refreshConfig(s); maybeStart(s, env);
}
function finishMatch(s: DuelLiveState, reason: "complete" | "unresolved") {
  s.phase = "complete"; s.nextUserId = null; s.startsAt = null; s.endsAt = null;
  if (reason === "unresolved") { s.result = { winnerIds: [], reason }; return; }
  const top = Math.max(...s.players.map(p => p.score));
  const winners = s.players.filter(p => p.score === top).map(p => p.userId);
  s.result = { winnerIds: winners, reason: winners.length === 2 ? "tie" : "complete" };
}
function recordBase(s: DuelLiveState, env: DuelLiveEnvironment, frame?: DuelLiveFrame, observation?: DuelLiveObservation): DuelLiveRecord {
  return { id: env.id(), turnId: s.turnId, verificationId: s.verificationId, userId: s.activeUserId,
    kind: s.gameId === "one-more" ? "sequence" : s.gameId === "just-right" ? "timing" : "object",
    status: "valid", source: s.mode, round: s.roundNumber, set: s.setNumber, at: env.now,
    sequenceLength: null, lowerMs: null, upperMs: null, objectDescription: null,
    sizeLower: null, sizeUpper: null, imagePath: null,
    evidence: frame ? { capturedAtMs: frame.capturedAtMs, uncertaintyMs: frame.uncertaintyMs, frameId: frame.frameId,
      model: s.mode === "ai" ? frame.model ?? null : null, promptVersion: s.mode === "ai" ? frame.promptVersion ?? null : null,
      limitations: (observation?.limitations ?? []).slice(0, 6).map(value => value.slice(0, 160)) } : null };
}
function append(s: DuelLiveState, r: DuelLiveRecord) {
  s.records.push(r); s.lastResult = r; active(s).completedTurns++;
  active(s).ready = false; active(s).choice = null;
  delete s.internal.preparedAt[s.activeUserId];
}
function finishSequence(s: DuelLiveState, passed: boolean, env: DuelLiveEnvironment, frame?: DuelLiveFrame, observation?: DuelLiveObservation) {
  const r = recordBase(s, env, frame, observation); r.status = passed ? "valid" : "failed";
  r.sequenceLength = passed ? s.config.sequence.length : s.progress.index;
  if (passed) s.internal.chain = [...s.config.sequence];
  append(s, r);
  if (!passed) other(s, s.activeUserId).score += 1;
  if (!passed || s.internal.chain.length >= s.config.maxChainLength) {
    if (s.setNumber === 2) { finishMatch(s, "complete"); return; }
    s.setNumber = 2; s.roundNumber = 2; s.internal.chain = [];
    const first = s.players.find(p => p.slot !== s.internal.firstSlot)!;
    newTurn(s, first.userId, env, true);
  } else newTurn(s, other(s, s.activeUserId).userId, env);
}
/** Best estimate of how far a hold was from the target: the middle of what the photos allow. */
export function timingError(lowerMs: number, upperMs: number, targetMs: number): number {
  return Math.abs((lowerMs + upperMs) / 2 - targetMs);
}
export function timingMargin(photoGapMs: number): number {
  return photoGapMs > JUST_RIGHT_SPARSE_MS ? photoGapMs : JUST_RIGHT_MARGIN_MS;
}
function finishTiming(s: DuelLiveState, r: DuelLiveRecord, env: DuelLiveEnvironment) {
  append(s, r);
  s.internal.timingGaps = { ...s.internal.timingGaps, [r.id]: s.internal.photoGapMs ?? 0 };
  const pair = s.records.filter(x => x.kind === "timing" && x.round === s.roundNumber);
  if (pair.length === 2) {
    if (pair.every(x => x.status === "valid")) {
      const target = s.internal.targets[s.roundNumber - 1] * 1000;
      const a = timingError(pair[0].lowerMs!, pair[0].upperMs!, target);
      const b = timingError(pair[1].lowerMs!, pair[1].upperMs!, target);
      const margin = timingMargin(Math.max(...pair.map(x => s.internal.timingGaps?.[x.id] ?? 0)));
      if (b - a >= margin) player(s, pair[0].userId).score++;
      else if (a - b >= margin) player(s, pair[1].userId).score++;
      else { player(s, pair[0].userId).score += 0.5; player(s, pair[1].userId).score += 0.5; }
    }
    if (s.roundNumber === 3) {
      const eligible = [1, 2, 3].some(round => s.records.filter(x => x.round === round && x.status === "valid").length === 2);
      finishMatch(s, eligible ? "complete" : "unresolved"); return;
    }
    s.roundNumber++;
    const slot = s.roundNumber % 2 === 1 ? s.internal.firstSlot : s.internal.firstSlot === 1 ? 2 : 1;
    newTurn(s, s.players.find(p => p.slot === slot)!.userId, env, true);
  } else newTurn(s, other(s, s.activeUserId).userId, env);
}
function finishObject(s: DuelLiveState, r: DuelLiveRecord, env: DuelLiveEnvironment) {
  append(s, r);
  for (const p of s.players) p.score = Math.max(0, ...s.records.filter(x => x.userId === p.userId && x.status === "valid").map(x => x.sizeLower ?? 0));
  if (s.players.every(p => p.completedTurns === 3)) {
    const ranges = s.players.map(p => s.records.filter(x => x.userId === p.userId && x.status === "valid" && x.kind === "object"));
    if (ranges.some(rs => rs.length === 0)) { finishMatch(s, "unresolved"); return; }
    const best = ranges.map(rs => [Math.max(...rs.map(x => x.sizeLower!)), Math.max(...rs.map(x => x.sizeUpper!))]);
    s.phase = "complete"; s.nextUserId = null;
    const winner = best[0][0] > best[1][1] ? 0 : best[1][0] > best[0][1] ? 1 : -1;
    s.result = { winnerIds: winner < 0 ? s.players.map(p => p.userId) : [s.players[winner].userId], reason: winner < 0 ? "tie" : "complete" };
    return;
  }
  const next = other(s, s.activeUserId).userId;
  s.roundNumber = Math.min(3, Math.floor(s.records.length / 2) + 1);
  newTurn(s, next, env);
}
function unclear(s: DuelLiveState, message: string) {
  s.phase = "inconclusive"; s.progress.status = "unclear"; s.progress.message = message;
  s.startsAt = null; s.endsAt = null;
}
function tick(s: DuelLiveState, env: DuelLiveEnvironment) {
  expireReady(s, env.now); maybeStart(s, env);
  if (s.phase === "countdown" && s.startsAt !== null && env.now >= s.startsAt) s.phase = "playing";
  // A missing answer or frame is never a timeout loss.
  if (s.phase === "playing" && s.endsAt !== null && env.now > s.endsAt + 8000) unclear(s, "The observation window ended. Try this turn again.");
  if (s.phase === "verifying" && s.internal.verificationStartedAt !== null && env.now > s.internal.verificationStartedAt + 30000)
    unclear(s, "The check took too long. Verify again when connected.");
}
function changed(previous: DuelLiveState, next: DuelLiveState, now: number) {
  if (JSON.stringify(previous) === JSON.stringify(next)) return previous;
  next.revision = previous.revision + 1; next.serverNow = now; return next;
}
export function createDuelLiveState(seed: DuelLiveSeed, mode: DuelLiveMode, env: DuelLiveEnvironment): DuelLiveState {
  if (seed.players.length !== 2 || new Set(seed.players.map(p => p.userId)).size !== 2 ||
    new Set(seed.players.map(p => p.slot)).size !== 2 || !seed.players.some(p => p.userId === seed.hostUserId && p.slot === 1)) fail("INVALID_PLAYERS");
  const pool = [3, 4, 5, 6, 7, 8], targets: number[] = [];
  for (let i = 0; i < 3; i++) targets.push(pool.splice(env.randomInt(pool.length), 1)[0]);
  const firstSlot = (1 + env.randomInt(2)) as 1 | 2;
  const players: DuelLivePlayer[] = seed.players.map(p => ({ ...p, ready: false, choice: null, score: 0, completedTurns: 0 }));
  const actor = players.find(p => p.slot === firstSlot)!;
  const s: DuelLiveState = {
    roomId: seed.roomId, launchId: seed.launchId, matchId: env.id(), turnId: env.id(), revision: 1,
    gameId: seed.gameId, mode, rulesVersion: DUEL_LIVE_RULES_VERSION, phase: "preparing", hostUserId: seed.hostUserId,
    activeUserId: actor.userId, nextUserId: players.find(p => p.userId !== actor.userId)!.userId, players,
    initialReady: seed.gameId === "pawrange", turnNumber: 1, roundNumber: 1, roundCount: seed.gameId === "one-more" ? 2 : 3,
    setNumber: 1, setCount: seed.gameId === "one-more" ? 2 : 1, startsAt: null, endsAt: null, serverNow: env.now,
    config: { sequence: [], stance: "sit", targetSeconds: seed.gameId === "just-right" ? targets[0] : null, maxChainLength: 6 },
    progress: { index: 0, total: 1, observedPose: null, status: "waiting", message: null },
    verificationId: null, records: [], lastResult: null, result: null,
    internal: { targets, chain: [], firstSlot, initialAcknowledged: [], preparedAt: {}, retryCount: 0,
      epoch: null, lastSeq: -1, seenFrames: [], candidatePose: null, candidateCount: 0, previousFrame: null,
      holdStart: null, holdEnd: null, releaseCount: 0, lastTargetAt: null, lastTargetUncertainty: 0,
      startPose: null, baselineSeen: false, photoGapMs: 0, timingGaps: {},
      requestIds: [], verificationStartedAt: null, issuedAt: env.now, outcomePending: false },
  };
  return s;
}

export function reduceDuelLive(state: DuelLiveState, actorId: string, command: DuelLiveCommand, env: DuelLiveEnvironment): DuelLiveState {
  player(state, actorId);
  if (command.action === "dev_observation") {
    if (state.mode !== "dev") fail("DEV_DISABLED");
    actorOnly(state, actorId);
    const epoch = state.internal.epoch ?? "dev";
    const claimed = state.internal.epoch ? state : claimDuelLiveEpoch(state, actorId, state.turnId, epoch, env);
    const observed = applyDuelLiveObservation(claimed, actorId, claimed.turnId, { epoch, seq: claimed.internal.lastSeq + 1,
      capturedAtMs: command.capturedAtMs ?? env.now, uncertaintyMs: 50, frameId: env.id() }, command.observation, env);
    // Claim + evidence are one logical command and one CAS write.
    return { ...observed, revision: state.revision + 1, serverNow: env.now };
  }
  if (command.action === "verify" && state.internal.requestIds.includes(command.requestId)) return state;
  const s = clone(state); tick(s, env);
  if (command.action === "get") return changed(state, s, env.now);
  if (s.phase === "complete") fail("COMPLETE");
  const me = player(s, actorId);
  switch (command.action) {
    case "configure":
      if (actorId !== s.hostUserId) fail("HOST_REQUIRED");
      if (s.gameId !== "just-right" || s.records.length || s.initialReady || s.players.some(p => p.ready)) fail("CONFIG_LOCKED");
      if (!["sit", "down"].includes(command.stance)) fail("INVALID_INPUT");
      s.config.stance = command.stance; break;
    case "prepare": {
      if (s.gameId === "pawrange") fail("USE_VERIFY");
      if (s.activeUserId === actorId && s.phase !== "preparing") fail("PHASE");
      if (["inconclusive", "interrupted"].includes(s.phase)) fail("PHASE");
      if (s.gameId === "one-more") {
        if (!command.choice || !POSES.includes(command.choice)) fail("CHOOSE_POSE");
        const last = actorId === s.activeUserId ? s.internal.chain.at(-1) : active(s).choice;
        if (actorId !== s.activeUserId && !last) fail("WAIT_FOR_CHOICE");
        if (last === command.choice) fail("REPEATED_POSE");
        if (actorId === s.activeUserId && me.choice !== command.choice) {
          const friend = other(s, actorId); friend.ready = false;
          if (friend.choice === command.choice) friend.choice = null;
        }
        me.choice = command.choice!;
      }
      me.ready = true; s.internal.preparedAt[actorId] = env.now;
      if (!s.internal.initialAcknowledged.includes(actorId)) s.internal.initialAcknowledged.push(actorId);
      refreshConfig(s); maybeStart(s, env); break;
    }
    case "cancel":
      if (actorId === s.activeUserId && !["preparing", "countdown"].includes(s.phase)) fail("PHASE");
      me.ready = false; delete s.internal.preparedAt[actorId];
      if (actorId === s.activeUserId && s.phase === "countdown") {
        s.phase = "preparing"; s.startsAt = null; s.endsAt = null; clearEvidence(s);
      }
      if (s.gameId === "one-more" && actorId === s.activeUserId) { other(s, actorId).ready = false; me.choice = null; refreshConfig(s); }
      break;
    case "verify":
      actorOnly(s, actorId);
      if (s.gameId !== "pawrange" || !["preparing", "inconclusive", "interrupted"].includes(s.phase)) fail("PHASE");
      if (!/^[a-zA-Z0-9_-]{8,100}$/.test(command.requestId)) fail("INVALID_REQUEST_ID");
      { const epoch = s.internal.epoch; clearEvidence(s); s.internal.epoch = epoch; }
      s.verificationId = command.requestId; s.internal.requestIds = [...s.internal.requestIds, command.requestId].slice(-128);
      s.internal.verificationStartedAt = env.now; s.phase = "verifying"; break;
    case "retry":
      actorOnly(s, actorId);
      if (!["inconclusive", "interrupted"].includes(s.phase) || s.gameId === "pawrange") fail("PHASE");
      if (s.internal.retryCount >= 1 && s.phase === "inconclusive") {
        if (s.gameId === "one-more") finishMatch(s, "unresolved");
        else { const r = recordBase(s, env); r.status = "inconclusive"; finishTiming(s, r, env); }
        break;
      }
      s.internal.retryCount++; s.turnId = env.id(); s.internal.issuedAt = env.now;
      s.phase = "preparing"; clearEvidence(s); me.ready = true; s.internal.preparedAt[actorId] = env.now;
      other(s, actorId).ready = false; maybeStart(s, env); break;
    case "skip": {
      actorOnly(s, actorId); if (s.gameId !== "pawrange" || s.phase === "verifying") fail("PHASE");
      const r = recordBase(s, env); r.kind = "skip"; r.status = "skipped"; finishObject(s, r, env); break;
    }
    case "interrupt":
      // A spectator's backgrounding never ends the actor's attempt.
      me.ready = false;
      if (actorId === s.activeUserId && ["countdown", "playing", "verifying"].includes(s.phase)) {
        s.phase = "interrupted"; s.progress.message = "The turn was interrupted. Try again when ready.";
        s.startsAt = null; s.endsAt = null; s.internal.epoch = null;
      }
      break;
  }
  return changed(state, s, env.now);
}

export function claimDuelLiveEpoch(state: DuelLiveState, actorId: string, turnId: string, epoch: string, env: DuelLiveEnvironment): DuelLiveState {
  actorOnly(state, actorId); if (state.turnId !== turnId) fail("STALE_TURN");
  const recovery = ["inconclusive", "interrupted"].includes(state.phase);
  if (!recovery && !["preparing", "countdown", "playing", "verifying"].includes(state.phase)) fail("PHASE");
  if (state.internal.epoch === epoch) return state;
  const s = clone(state);
  if (recovery) {
    // Warm a replacement connection before Retry/Verify, without restarting or scoring the attempt.
    s.internal.epoch = epoch;
    return changed(state, s, env.now);
  }
  if (s.internal.epoch && s.internal.lastSeq >= 0 && s.gameId !== "pawrange") {
    unclear(s, "The camera stream changed. Repeat this turn."); s.internal.epoch = epoch;
  } else { clearEvidence(s); s.internal.epoch = epoch; maybeStart(s, env); }
  return changed(state, s, env.now);
}

/** Two photos confirm a pose. When they are far apart a short hold may only fit one, so one is enough. */
function poseConfirmed(s: DuelLiveState): boolean {
  return s.internal.candidateCount >= ((s.internal.photoGapMs ?? 0) > JUST_RIGHT_SPARSE_MS ? 1 : 2);
}
function endHold(s: DuelLiveState, frame: DuelLiveFrame) {
  const last = s.internal.lastTargetAt!;
  s.internal.holdEnd = { low: last - s.internal.lastTargetUncertainty, high: frame.capturedAtMs + frame.uncertaintyMs };
  s.internal.photoGapMs = Math.max(s.internal.photoGapMs ?? 0, frame.capturedAtMs - last);
}

export function applyDuelLiveObservation(state: DuelLiveState, actorId: string, turnId: string,
  frame: DuelLiveFrame, observation: DuelLiveObservation, env: DuelLiveEnvironment): DuelLiveState {
  actorOnly(state, actorId); if (turnId !== state.turnId || frame.epoch !== state.internal.epoch) fail("STALE_STREAM");
  if (!["countdown", "playing", "verifying"].includes(state.phase)) fail("PHASE");
  const maximumUncertainty = state.gameId === "just-right" ? 500 : 2000;
  if (!Number.isInteger(frame.seq) || frame.seq < 0 || !millis(frame.capturedAtMs) || !millis(frame.uncertaintyMs) || frame.uncertaintyMs > maximumUncertainty ||
    frame.capturedAtMs > env.now + frame.uncertaintyMs || frame.capturedAtMs < state.internal.issuedAt - 1000) fail("INVALID_FRAME");
  if (frame.seq <= state.internal.lastSeq || state.internal.seenFrames.includes(frame.frameId)) return state;
  const s = clone(state); tick(s, env);
  if (!["countdown", "playing", "verifying"].includes(s.phase)) return changed(state, s, env.now);
  const previous = s.internal.previousFrame;
  if (previous && frame.capturedAtMs <= previous.capturedAtMs) fail("FRAME_ORDER");
  s.internal.lastSeq = frame.seq; s.internal.seenFrames = [...s.internal.seenFrames, frame.frameId].slice(-96);
  s.progress.observedPose = POSES.includes(observation.posture as DuelLivePose) ? observation.posture as DuelLivePose : null;
  s.progress.status = observation.visibility === "clear" ? "observing" : "unclear";
  s.progress.message = observation.visibility === "clear" ? null : "Keep your dog and the object clearly in view.";
  if (s.gameId === "pawrange") {
    if (frame.capturedAtMs < (s.internal.verificationStartedAt ?? env.now) - 5000) fail("STALE_FRAME");
    const low = observation.sizeLower, high = observation.sizeUpper;
    if (observation.visibility !== "clear" || observation.mouthRelation !== "held_in_mouth" || observation.humanSupport !== "not_observed")
      unclear(s, "Show your dog holding the object clearly, then verify again.");
    else if (observation.sizeBasis !== "object_absolute_estimate" || !Number.isInteger(low) || !Number.isInteger(high) ||
      low! < 1 || high! > 4 || low! > high! || high! - low! > 1 || !observation.objectDescription?.trim() ||
      s.mode === "ai" && !frame.imagePath)
      unclear(s, "The object's size is unclear. Show the whole object and verify again.");
    else {
      const r = recordBase(s, env, frame, observation); r.objectDescription = observation.objectDescription.trim().slice(0, 100);
      r.sizeLower = low!; r.sizeUpper = high!; r.imagePath = frame.imagePath ?? null;
      finishObject(s, r, env);
    }
    return changed(state, s, env.now);
  }
  const gap = previous ? frame.capturedAtMs - previous.capturedAtMs : 0;
  if (gap > MAX_GAP && (s.progress.index > 0 || s.internal.holdStart)) {
    unclear(s, "Part of the movement was missed. Repeat this turn."); return changed(state, s, env.now);
  }
  if (s.gameId === "one-more") {
    const seen = observation.visibility === "clear" ? s.progress.observedPose : null;
    // The latest pose before the cue, or the first one after it, is where the dog started.
    if (seen && s.startsAt !== null && (frame.capturedAtMs < s.startsAt || !s.internal.startPose)) s.internal.startPose = seen;
    if (s.startsAt === null || frame.capturedAtMs < s.startsAt || s.endsAt !== null && frame.capturedAtMs > s.endsAt)
      return changed(state, s, env.now);
    const pose = s.progress.observedPose;
    if (observation.visibility !== "clear" || !pose || gap > MAX_GAP) {
      s.internal.candidatePose = null; s.internal.candidateCount = 0;
    } else if (s.progress.index > 0 ? pose === s.config.sequence[s.progress.index - 1]
      : pose === s.internal.startPose && pose !== s.config.sequence[0] && frame.capturedAtMs < s.startsAt + ONE_MORE_START_GRACE_MS) {
      s.internal.candidatePose = null; s.internal.candidateCount = 0;
    } else {
      const distinct = !previous || gap >= 700;
      if (pose !== s.internal.candidatePose) { s.internal.candidatePose = pose; s.internal.candidateCount = 1; }
      else if (distinct) s.internal.candidateCount++;
      if (s.internal.candidateCount >= 2) {
        if (pose !== s.config.sequence[s.progress.index]) finishSequence(s, false, env, frame, observation);
        else {
          s.progress.index++; s.internal.candidatePose = null; s.internal.candidateCount = 0;
          if (s.progress.index === s.config.sequence.length) finishSequence(s, true, env, frame, observation);
        }
      }
    }
  } else {
    const clear = observation.visibility === "clear" && s.progress.observedPose !== null;
    const moving = observation.visibility === "clear" && observation.posture === "transition";
    const hadBaseline = !!s.internal.baselineSeen && gap <= MAX_GAP;
    // A photo taken while the dog is getting into the pose keeps the clear pose seen before it.
    s.internal.baselineSeen = clear ? observation.posture !== s.config.stance : moving && hadBaseline;
    if (moving && s.internal.holdStart && poseConfirmed(s)) {
      // The hold ended between the last target photo and this one, once a different pose confirms it.
      if (s.internal.lastTargetAt === null || !s.internal.holdEnd && frame.capturedAtMs - s.internal.lastTargetAt > MAX_GAP)
        unclear(s, "The release was unclear. Repeat the same target.");
      else if (!s.internal.holdEnd) endHold(s, frame);
    } else if (moving && s.internal.holdStart) {
      // One photo of the pose, then still moving: the dog has not settled yet.
      s.internal.holdStart = null; s.internal.lastTargetAt = null; s.internal.candidateCount = 0;
      s.progress.index = 0; s.internal.baselineSeen = true;
    } else if (!clear) {
      if (s.internal.holdStart) unclear(s, "The hold was obscured. Repeat the same target.");
      s.internal.candidateCount = 0;
    } else if (s.startsAt !== null && frame.capturedAtMs >= s.startsAt && (s.endsAt === null || frame.capturedAtMs <= s.endsAt)) {
      const target = observation.posture === s.config.stance;
      if (target) {
        if (s.internal.holdEnd || s.internal.holdStart && previous?.posture === "transition") { unclear(s, "The release was unclear. Repeat the same target."); }
        else {
          if (!s.internal.holdStart && previous && hadBaseline) {
            s.internal.photoGapMs = gap;
            s.internal.holdStart = { low: Math.max(s.startsAt, previous.capturedAtMs - previous.uncertaintyMs), high: frame.capturedAtMs + frame.uncertaintyMs };
          }
          s.internal.lastTargetAt = frame.capturedAtMs; s.internal.lastTargetUncertainty = frame.uncertaintyMs;
          if (!s.internal.candidateCount || gap >= 700) s.internal.candidateCount++;
          s.progress.index = s.internal.holdStart && poseConfirmed(s) ? 1 : 0;
        }
      } else if (s.internal.holdStart && s.internal.lastTargetAt !== null && poseConfirmed(s)) {
        if (!s.internal.holdEnd) endHold(s, frame);
        s.internal.releaseCount++;
        if (s.internal.releaseCount >= 2 && gap >= 700) {
          const r = recordBase(s, env, frame, observation);
          const { holdStart, holdEnd } = s.internal;
          r.lowerMs = Math.max(0, holdEnd!.low - holdStart.high);
          r.upperMs = Math.max(r.lowerMs, holdEnd!.high - holdStart.low);
          finishTiming(s, r, env);
        }
      } else {
        // A target pose seen before a clear baseline does not count toward a later hold.
        s.internal.candidateCount = 0;
        s.internal.holdStart = null; s.internal.lastTargetAt = null;
        s.progress.index = 0;
      }
    }
  }
  // A terminal observation must not seed the next player's evidence.
  if (s.turnId === turnId && !["complete", "inconclusive"].includes(s.phase))
    s.internal.previousFrame = { posture: observation.visibility === "clear" ? observation.posture : "unknown",
      capturedAtMs: frame.capturedAtMs, uncertaintyMs: frame.uncertaintyMs };
  return changed(state, s, env.now);
}

export function toDuelLiveSnapshot(state: DuelLiveState, viewerId: string, now: number): DuelLiveSnapshot {
  player(state, viewerId);
  const { internal: _private, ...snapshot } = clone(state);
  snapshot.serverNow = now;
  if (snapshot.gameId === "just-right" && snapshot.phase !== "complete") {
    // Do not disclose the first actor's measurement before both finish the round.
    const unfinishedRound = snapshot.roundNumber;
    const count = snapshot.records.filter(r => r.round === unfinishedRound).length;
    if (count < 2) {
      snapshot.records = snapshot.records.map(r => r.round === unfinishedRound ? { ...r, lowerMs: null, upperMs: null } : r);
      if (snapshot.lastResult?.round === unfinishedRound) snapshot.lastResult = { ...snapshot.lastResult, lowerMs: null, upperMs: null };
    }
  }
  return snapshot;
}
