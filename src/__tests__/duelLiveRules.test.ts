import { applyDuelLiveObservation, claimDuelLiveEpoch, createDuelLiveState, reduceDuelLive,
  timingErrorRange, toDuelLiveSnapshot } from "../../supabase/functions/_shared/duel-live-rules";
import type { DuelLiveEnvironment, DuelLiveGame, DuelLiveMode, DuelLiveObservation, DuelLivePose, DuelLiveState } from "../../supabase/functions/_shared/duel-live-contract";

function game(gameId: DuelLiveGame, mode: DuelLiveMode = "dev") {
  let serial = 0;
  const env: DuelLiveEnvironment = { now: 100_000, id: () => `id-${++serial}`, randomInt: () => 0 };
  let state = createDuelLiveState({ roomId: "room", launchId: "launch", gameId, hostUserId: "a", players: [
    { userId: "a", dogId: "dog-a", name: "A", slot: 1 }, { userId: "b", dogId: "dog-b", name: "B", slot: 2 },
  ] }, mode, env);
  function command(actor: string, command: Parameters<typeof reduceDuelLive>[2]) { state = reduceDuelLive(state, actor, command, env); return state; }
  function claim() { state = claimDuelLiveEpoch(state, state.activeUserId, state.turnId, `epoch-${serial++}`, env); }
  function frame(at: number, observation: Partial<DuelLiveObservation>, imagePath?: string) {
    if (!state.internal.epoch) claim();
    env.now = at + 5;
    state = applyDuelLiveObservation(state, state.activeUserId, state.turnId, {
      epoch: state.internal.epoch!, seq: state.internal.lastSeq + 1, capturedAtMs: at, uncertaintyMs: 50,
      frameId: `frame-${serial++}`, imagePath,
    }, { visibility: "clear", posture: "unknown", ...observation }, env);
    return state;
  }
  function prepare(pose?: DuelLivePose, friendPose?: DuelLivePose) {
    const actor = state.activeUserId, friend = state.nextUserId!;
    command(actor, { action: "prepare", ...(pose ? { choice: pose } : {}) });
    if (!state.initialReady) command(friend, { action: "prepare", ...(friendPose ? { choice: friendPose } : {}) });
    claim();
  }
  function sequence() {
    const list = [...state.config.sequence];
    let time = state.startsAt! + 100;
    for (const posture of list) { frame(time, { posture }); time += 1000; frame(time, { posture }); time += 1000; }
  }
  function hold(seconds: number) {
    if (state.phase === "preparing") prepare();
    else claim();
    const cue = state.startsAt!;
    frame(cue - 500, { posture: "stand" });
    for (let i = 0; i < seconds; i++) frame(cue + 500 + i * 1000, { posture: state.config.stance });
    frame(cue + 500 + seconds * 1000, { posture: "stand" });
    frame(cue + 1500 + seconds * 1000, { posture: "stand" });
  }
  return { env, get s() { return state; }, command, claim, frame, prepare, sequence, hold };
}

describe("Duel Live authority and readiness", () => {
  test("no phase or score advance without explicit preparation, and outsider denied", () => {
    const g = game("one-more");
    expect(g.s.phase).toBe("preparing");
    expect(() => g.command("x", { action: "get" })).toThrow("NOT_MEMBER");
    expect(() => g.command("b", { action: "prepare", choice: "sit" })).toThrow("WAIT_FOR_CHOICE");
    g.command("a", { action: "prepare", choice: "sit" });
    expect(g.s.phase).toBe("preparing");
    expect(() => g.command("b", { action: "prepare", choice: "sit" })).toThrow("REPEATED_POSE");
    g.command("b", { action: "prepare", choice: "down" });
    expect(g.s.phase).toBe("countdown");
    expect(g.s.startsAt).toBe(103_000);
  });
  test("changing an active choice clears the friend's readiness", () => {
    const g = game("one-more"); g.prepare("sit", "down");
    g.command("a", { action: "cancel" });
    g.command("a", { action: "prepare", choice: "down" });
    expect(g.s.players[1].ready).toBe(false); expect(g.s.players[1].choice).toBe(null);
    expect(g.s.phase).toBe("preparing");
  });
  test("AI match rejects client dev observations", () => {
    const g = game("pawrange", "ai");
    expect(() => g.command("a", { action: "dev_observation", observation: { visibility: "clear", posture: "sit" } })).toThrow("DEV_DISABLED");
  });
  test("first dev observation claims its stream and commits exactly one revision", () => {
    const g = game("one-more");
    g.command("a", { action: "prepare", choice: "sit" });
    g.command("b", { action: "prepare", choice: "down" });
    const before = g.s.revision; g.env.now = g.s.startsAt! + 100;
    g.command("a", { action: "dev_observation", observation: { visibility: "clear", posture: "sit" } });
    expect(g.s.revision).toBe(before + 1); expect(g.s.internal.epoch).toBe("dev");
    expect(() => g.command("a", { action: "cancel" })).toThrow("PHASE");
    expect(g.s.config.sequence).toEqual(["sit"]);
  });
  test("a spectator interrupt does not stop the actor; old epoch cannot score", () => {
    const g = game("one-more"); g.prepare("sit", "down"); g.command("b", { action: "interrupt" });
    expect(g.s.phase).toBe("countdown");
    expect(() => applyDuelLiveObservation(g.s, "a", g.s.turnId, { epoch: "old", seq: 1, capturedAtMs: 103100,
      uncertaintyMs: 50, frameId: "old-frame" }, { visibility: "clear", posture: "sit" }, { ...g.env, now: 103200 })).toThrow("STALE_STREAM");
  });
  test.each(["one-more", "just-right"] as const)("%s reconnect warms the stream without consuming an interrupted turn", gameId => {
    const g = game(gameId); g.prepare("sit", "down");
    g.command("a", { action: "interrupt" });
    const recovered = claimDuelLiveEpoch(g.s, "a", g.s.turnId, "recovered-stream", g.env);
    expect(recovered.phase).toBe("interrupted"); expect(recovered.turnId).toBe(g.s.turnId);
    expect(recovered.records).toEqual([]); expect(recovered.config).toEqual(g.s.config);
    expect(recovered.progress).toEqual(g.s.progress); expect(recovered.internal.epoch).toBe("recovered-stream");
    const retried = reduceDuelLive(recovered, "a", { action: "retry" }, g.env);
    expect(retried.turnId).not.toBe(recovered.turnId); expect(retried.config).toEqual(recovered.config);
  });
  test.each(["one-more", "just-right"] as const)("AI %s starts the first cue only after both readiness and a warm epoch", gameId => {
    const g = game(gameId, "ai");
    g.command("a", { action: "prepare", ...(gameId === "one-more" ? { choice: "sit" as const } : {}) });
    g.command("b", { action: "prepare", ...(gameId === "one-more" ? { choice: "down" as const } : {}) });
    expect(g.s.phase).toBe("preparing"); expect(g.s.startsAt).toBeNull();
    g.env.now += 10000; g.command("a", { action: "get" });
    expect(g.s.phase).toBe("preparing"); expect(g.s.endsAt).toBeNull();
    g.claim(); expect(g.s.phase).toBe("countdown"); expect(g.s.startsAt).toBe(g.env.now + 3000);
  });
  test("AI auto-handoff and retry wait for the next warmed connection without using cue time", () => {
    const g = game("one-more", "ai"); g.prepare("sit", "down"); g.sequence();
    expect(g.s.activeUserId).toBe("b"); expect(g.s.players[1].ready).toBe(true);
    expect(g.s.phase).toBe("preparing"); expect(g.s.startsAt).toBeNull(); expect(g.s.internal.epoch).toBeNull();
    g.env.now += 10000; g.claim();
    expect(g.s.startsAt).toBe(g.env.now + 1200); expect(g.s.phase).toBe("countdown");
    g.command("b", { action: "interrupt" });
    g.command("b", { action: "retry" });
    expect(g.s.phase).toBe("preparing"); expect(g.s.internal.epoch).toBeNull();
    expect(g.s.startsAt).toBeNull(); expect(g.s.endsAt).toBeNull();
    g.env.now += 5000; g.claim();
    expect(g.s.phase).toBe("countdown"); expect(g.s.startsAt).toBe(g.env.now + 1200);
  });
});

describe("One More live chain", () => {
  test("two unique frames check a pose and atomically append the chain/hand off", () => {
    const g = game("one-more"); g.prepare("sit", "down");
    g.frame(103100, { posture: "sit" }); expect(g.s.records).toHaveLength(0);
    const before = g.s;
    const duplicate = applyDuelLiveObservation(before, "a", before.turnId, { epoch: before.internal.epoch!, seq: before.internal.lastSeq,
      capturedAtMs: 103100, uncertaintyMs: 50, frameId: "duplicate" }, { visibility: "clear", posture: "sit" }, { ...g.env, now: 103200 });
    expect(duplicate).toBe(before);
    g.frame(104100, { posture: "sit" });
    expect(g.s.records).toHaveLength(1); expect(g.s.activeUserId).toBe("b");
    expect(g.s.config.sequence).toEqual(["sit", "down"]); expect(g.s.phase).toBe("countdown");
  });
  test("all twelve successful turns finish two alternating-start sets", () => {
    const g = game("one-more");
    const poses: DuelLivePose[] = ["sit", "down", "stand"];
    for (let turn = 0; turn < 12; turn++) {
      if (g.s.phase === "preparing") {
        const next = poses[g.s.internal.chain.length % 3];
        g.prepare(next, poses[(g.s.internal.chain.length + 1) % 3]);
      }
      g.sequence();
    }
    expect(g.s.phase).toBe("complete"); expect(g.s.records).toHaveLength(12);
    expect(g.s.records[0].userId).toBe("a"); expect(g.s.records[6].userId).toBe("b");
    expect(g.s.result?.reason).toBe("tie");
  });
  test("wrong confirmed pose ends a set; missing frames do not award opponent points", () => {
    const g = game("one-more"); g.prepare("sit", "down");
    g.frame(103100, { posture: "stand" }); g.frame(104100, { posture: "stand" });
    expect(g.s.setNumber).toBe(2); expect(g.s.players[1].score).toBe(1);
    const h = game("one-more"); h.prepare("sit", "down"); h.env.now = h.s.endsAt! + 9000; h.command("a", { action: "get" });
    expect(h.s.phase).toBe("inconclusive"); expect(h.s.players.map(p => p.score)).toEqual([0, 0]);
  });
});

describe("Just Right random targets and interval scoring", () => {
  test("targets are server-owned, unique, and hidden future targets stay private", () => {
    const g = game("just-right");
    expect(new Set(g.s.internal.targets).size).toBe(3);
    expect(g.s.config.targetSeconds).toBe(3);
    const publicState = toDuelLiveSnapshot(g.s, "a", g.env.now);
    expect("internal" in publicState).toBe(false);
    expect(JSON.stringify(publicState)).not.toContain('"targets"');
  });
  test("measurement uses capture boundaries and hides the first score before the pair ends", () => {
    const g = game("just-right"); g.prepare(); g.hold(3);
    const r = g.s.records[0];
    expect(r.lowerMs).toBe(1900); expect(r.upperMs).toBe(3550);
    expect(toDuelLiveSnapshot(g.s, "b", g.env.now).records[0].lowerMs).toBeNull();
    g.hold(3);
    expect(g.s.roundNumber).toBe(2); expect(g.s.config.targetSeconds).toBe(4);
    expect(g.s.players.map(p => p.score)).toEqual([0.5, 0.5]);
  });
  test("all six attempts finish; overlapping intervals never manufacture precise winners", () => {
    const g = game("just-right");
    for (let i = 0; i < 6; i++) g.hold(g.s.config.targetSeconds!);
    expect(g.s.phase).toBe("complete"); expect(g.s.players.map(p => p.score)).toEqual([1.5, 1.5]);
    expect(timingErrorRange(4000, 6000, 5000)).toEqual([0, 1000]);
  });
  test("occlusion during a hold is inconclusive and retry retains the random target", () => {
    const g = game("just-right"); g.prepare();
    g.frame(102500, { posture: "stand" }); g.frame(103500, { posture: "sit" });
    g.frame(104500, { posture: "unknown", visibility: "obscured" });
    expect(g.s.phase).toBe("inconclusive");
    const target = g.s.config.targetSeconds, oldTurn = g.s.turnId;
    g.command("a", { action: "retry" });
    expect(g.s.config.targetSeconds).toBe(target); expect(g.s.turnId).not.toBe(oldTurn);
  });
  test("an unconfirmed short pose cannot seed a later hold's boundary", () => {
    const g = game("just-right"); g.prepare();
    g.frame(102500, { posture: "stand" }); g.frame(103500, { posture: "sit" });
    g.frame(104500, { posture: "stand" });
    expect(g.s.internal.holdStart).toBeNull(); expect(g.s.progress.index).toBe(0);
    g.frame(105500, { posture: "sit" }); g.frame(106500, { posture: "sit" });
    expect(g.s.internal.holdStart?.low).toBe(104450);
    g.frame(107500, { posture: "stand" }); g.frame(108500, { posture: "stand" });
    expect(g.s.records[0].lowerMs).toBe(900); expect(g.s.records[0].upperMs).toBe(3100);
  });
  test("a visible release transition is bracketed instead of treated as camera loss", () => {
    const g = game("just-right"); g.prepare();
    g.frame(102500, { posture: "stand" }); g.frame(103500, { posture: "sit" }); g.frame(104500, { posture: "sit" });
    g.frame(105500, { posture: "transition" }); expect(g.s.phase).toBe("playing");
    g.frame(106500, { posture: "stand" }); g.frame(107500, { posture: "stand" });
    expect(g.s.records[0].status).toBe("valid");
    expect(g.s.records[0].lowerMs).toBe(900); expect(g.s.records[0].upperMs).toBe(3550);
    expect(g.s.records[0].evidence?.capturedAtMs).toBe(107500);
  });
});

describe("Pawrange verify and absolute coarse size records", () => {
  const object = (low = 2, high = low): Partial<DuelLiveObservation> => ({ mouthRelation: "held_in_mouth",
    humanSupport: "not_observed", objectDescription: "Fabric toy", sizeBasis: "object_absolute_estimate", sizeLower: low, sizeUpper: high });
  test("Verify is required; a claimed warm connection survives Verify", () => {
    const g = game("pawrange"); g.claim(); const epoch = g.s.internal.epoch;
    expect(() => g.frame(100100, object())).toThrow("PHASE");
    g.command("a", { action: "verify", requestId: "verify-first" }); expect(g.s.internal.epoch).toBe(epoch);
    g.frame(100200, object()); expect(g.s.records).toHaveLength(1); expect(g.s.activeUserId).toBe("b");
    g.command("a", { action: "verify", requestId: "verify-first" }); expect(g.s.records).toHaveLength(1);
  });
  test("mouth proximity and unclear/relative sizes do not create zero or valid records", () => {
    const g = game("pawrange");
    g.command("a", { action: "verify", requestId: "verify-bad-mouth" });
    g.frame(100100, { ...object(), mouthRelation: "near_mouth_only" });
    expect(g.s.phase).toBe("inconclusive"); expect(g.s.records).toHaveLength(0);
    g.command("a", { action: "verify", requestId: "verify-bad-size" });
    g.frame(100200, { ...object(), sizeBasis: null });
    expect(g.s.records).toHaveLength(0);
  });
  test("AI requires stored representative media and six records compare best candidate ranges", () => {
    const g = game("pawrange", "ai");
    for (let i = 0; i < 6; i++) {
      const id = g.s.activeUserId;
      g.command(id, { action: "verify", requestId: `verify-object-${i}` });
      g.frame(g.env.now + 100, object(id === "a" ? 4 : 2), `room/match/turn/${i}.jpg`);
    }
    expect(g.s.phase).toBe("complete"); expect(g.s.result?.winnerIds).toEqual(["a"]);
    expect(g.s.records).toHaveLength(6); expect(g.s.players.map(p => p.completedTurns)).toEqual([3, 3]);
    expect(g.s.records.every(record => record.evidence?.frameId && record.evidence.uncertaintyMs === 50)).toBe(true);
  });
  test("missing stored AI image and unsupported objects remain unscored", () => {
    const g = game("pawrange", "ai");
    g.command("a", { action: "verify", requestId: "verify-no-media" });
    g.frame(100100, object());
    expect(g.s.phase).toBe("inconclusive"); expect(g.s.records).toHaveLength(0);
    g.command("a", { action: "verify", requestId: "verify-too-wide" });
    g.frame(100200, object(1, 4), "frame.jpg");
    expect(g.s.records).toHaveLength(0);
  });
  test("inconclusive Pawrange can reconnect before Verify without changing the attempt", () => {
    const g = game("pawrange", "ai");
    g.command("a", { action: "verify", requestId: "verify-recovery" });
    g.frame(100100, { ...object(), mouthRelation: "occluded" });
    const before = g.s, recovered = claimDuelLiveEpoch(before, "a", before.turnId, "recovery-epoch", g.env);
    expect(recovered.phase).toBe("inconclusive"); expect(recovered.turnId).toBe(before.turnId);
    expect(recovered.verificationId).toBe(before.verificationId); expect(recovered.records).toEqual(before.records);
    expect(recovered.internal.epoch).toBe("recovery-epoch");
    const retried = reduceDuelLive(recovered, "a", { action: "verify", requestId: "verify-reconnected" }, g.env);
    expect(retried.phase).toBe("verifying"); expect(retried.internal.epoch).toBe("recovery-epoch");
  });
  test("overlapping best-size ranges produce a tie", () => {
    const g = game("pawrange");
    for (let i = 0; i < 6; i++) {
      const id = g.s.activeUserId; g.command(id, { action: "verify", requestId: `verify-overlap-${i}` });
      g.frame(g.env.now + 100, object(id === "a" ? 2 : 3, 3));
    }
    expect(g.s.result?.reason).toBe("tie");
  });
});
