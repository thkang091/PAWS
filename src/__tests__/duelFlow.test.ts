import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AVAILABLE_DUEL_GAMES, DEFAULT_DUEL_GAME_ID, DUEL_GAME_IDS, duelClock, duelCue, findDuelGame, isDuelGamePaused, type DuelFlowSnapshot,
} from "../features/game/duel/duelFlow";
import {
  DuelFlowResponseGate, duelFlowError, duelFlowTerminal, parseDuelFlow, requestDuelFlow,
} from "../features/game/duel/duelFlowApi";

const USER = "11111111-1111-4111-8111-111111111111";
const FRIEND = "22222222-2222-4222-8222-222222222222";
const ROOM = "33333333-3333-4333-8333-333333333333";
const MATCH = "44444444-4444-4444-8444-444444444444";
const ROUND = "55555555-5555-4555-8555-555555555555";
const SECOND_ROUND = "66666666-6666-4666-8666-666666666666";
const SECOND_MATCH = "77777777-7777-4777-8777-777777777777";
const START = Date.parse("2026-11-13T12:00:08.000Z");

const snapshot = (patch: Partial<DuelFlowSnapshot> = {}): DuelFlowSnapshot => ({
  roomId: ROOM, matchId: MATCH, roundId: ROUND, gameId: "rock-paper-woof", phase: "preparing",
  revision: 1, roundNumber: 1, roundCount: 3, durationSeconds: 20,
  startsAt: null, endsAt: null, serverTime: "2026-11-13T12:00:00.000Z",
  hostUserId: USER, meUserId: USER,
  config: { sequence: [], stance: "sit", targetSeconds: 3, objects: [] },
  players: [USER, FRIEND].map(userId => ({
    userId, dogId: userId, name: userId === USER ? "My dog" : "Friend’s dog", choice: null,
    choiceLocked: false, cameraReady: false, capturing: false, submitted: false, continued: false,
  })),
  verification: "disabled", score: null, winnerUserId: null, ...patch,
});

describe("Duel flow response boundary", () => {
  test("paused game remains readable but is excluded from available entry points", () => {
    expect(AVAILABLE_DUEL_GAMES.map(game => game.id)).toEqual(["one-more", "just-right", "pawrange"]);
    expect(DEFAULT_DUEL_GAME_ID).toBe("one-more");
    expect(isDuelGamePaused("rock-paper-woof")).toBe(true);
    expect(isDuelGamePaused("one-more")).toBe(false);
    expect(findDuelGame("rock-paper-woof")?.title).toBe("Rock, Paper, Woof");
    expect(parseDuelFlow(snapshot(), ROOM, USER).gameId).toBe("rock-paper-woof");
    expect(duelFlowTerminal({ message: "DUEL_GAME_PAUSED" })).toBe(true);
    expect(duelFlowError({ message: "DUEL_GAME_PAUSED" })).toBe("Rock, Paper, Woof is on hold. Choose another game in your room.");
  });

  test.each(DUEL_GAME_IDS)("accepts %s without issuing a score or winner", gameId => {
    const value = snapshot({ gameId, roundCount: gameId === "one-more" ? 5 : 3 });
    expect(parseDuelFlow(value, ROOM, USER)).toMatchObject({ gameId, verification: "disabled", score: null, winnerUserId: null });
  });

  test("rejects responses belonging to another account or room", () => {
    expect(() => parseDuelFlow(snapshot(), FRIEND, USER)).toThrow("DUEL_FLOW_INVALID_RESPONSE");
    expect(() => parseDuelFlow(snapshot(), ROOM, FRIEND)).toThrow("DUEL_FLOW_INVALID_RESPONSE");
    expect(() => parseDuelFlow(snapshot({ players: [snapshot().players[1]] }), ROOM, USER)).toThrow("DUEL_FLOW_INVALID_RESPONSE");
  });

  test("duplicate participant IDs cannot stand in for two different players", () => {
    const value = snapshot();
    value.players[1] = { ...value.players[0], name: "A duplicated participant" };
    expect(() => parseDuelFlow(value, ROOM, USER)).toThrow("DUEL_FLOW_INVALID_RESPONSE");
  });

  test.each(["preparing", "countdown", "recording", "review", "interrupted"] as const)(
    "rejects a leaked opponent choice during %s", phase => {
      const value = snapshot({ phase });
      value.players[1].choice = "down";
      value.players[1].choiceLocked = true;
      expect(() => parseDuelFlow(value, ROOM, USER)).toThrow("DUEL_FLOW_PRIVATE_CHOICE");
    },
  );

  test("own locked choice is visible while opponent is only a lock flag", () => {
    const value = snapshot();
    value.players[0].choice = "stand";
    value.players.forEach(player => { player.choiceLocked = true; });
    const parsed = parseDuelFlow(value, ROOM, USER);
    expect(parsed.players[0].choice).toBe("stand");
    expect(parsed.players[1]).toMatchObject({ choice: null, choiceLocked: true });
  });

  test.each(["round_complete", "complete"] as const)("reveals choices at %s without treating performance as verified", phase => {
    const value = snapshot({ phase });
    value.players.forEach(player => { player.submitted = true; player.choiceLocked = true; });
    value.players[0].choice = "sit";
    value.players[1].choice = "stand";
    expect(parseDuelFlow(value, ROOM, USER)).toMatchObject({ verification: "disabled", score: null, winnerUserId: null });
  });

  test.each([
    { score: 1 }, { winnerUserId: USER }, { verification: "verified" }, { score: { [USER]: 3 } },
  ])("rejects fabricated judgement data: %j", judgement => {
    expect(() => parseDuelFlow({ ...snapshot(), ...judgement }, ROOM, USER)).toThrow();
  });

  test.each([
    { startsAt: new Date(START).toISOString(), endsAt: null },
    { startsAt: null, endsAt: new Date(START + 20_000).toISOString() },
    { startsAt: new Date(START).toISOString(), endsAt: new Date(START + 19_999).toISOString() },
    { startsAt: new Date(START).toISOString(), endsAt: new Date(START - 20_000).toISOString() },
    { serverTime: "unparseable" },
    { durationSeconds: 21 },
  ])("rejects inconsistent or unsupported recording windows: %j", timing => {
    expect(() => parseDuelFlow({ ...snapshot(), ...timing }, ROOM, USER)).toThrow();
  });

  test("old PAWS Says and rounds beyond the match do not enter the new flow", () => {
    expect(findDuelGame("paws-says")).toBeUndefined();
    expect(() => parseDuelFlow({ ...snapshot(), gameId: "paws-says" }, ROOM, USER)).toThrow();
    expect(() => parseDuelFlow(snapshot({ roundNumber: 4 }), ROOM, USER)).toThrow("DUEL_FLOW_INVALID_RESPONSE");
  });
});

describe("response ordering across rounds and rematches", () => {
  test("an equal-revision older reply cannot roll back the server clock sample", () => {
    const gate = new DuelFlowResponseGate();
    const current = snapshot({ revision: 8, serverTime: "2026-11-13T12:00:03.000Z" });
    gate.accept(current, 8);
    expect(gate.accept(snapshot({ revision: 8, serverTime: "2026-11-13T12:00:01.000Z" }), 7)).toBe(false);
    expect(gate.snapshot).toBe(current);
  });

  test("a late old-round response cannot replace the next round", () => {
    const gate = new DuelFlowResponseGate();
    gate.accept(snapshot({ revision: 8, phase: "round_complete" }), 8);
    const next = snapshot({ revision: 9, roundNumber: 2, roundId: SECOND_ROUND });
    expect(gate.accept(next, 10)).toBe(true);
    expect(gate.accept(snapshot({ revision: 8, phase: "round_complete" }), 9)).toBe(false);
    expect(gate.snapshot).toBe(next);
  });

  test("a rematch may reset revisions, but a previous match cannot return on an older request", () => {
    const gate = new DuelFlowResponseGate();
    gate.accept(snapshot({ revision: 90, phase: "complete" }), 20);
    const rematch = snapshot({ matchId: SECOND_MATCH, roundId: SECOND_ROUND });
    expect(gate.accept(rematch, 22)).toBe(true);
    expect(gate.accept(snapshot({ revision: 91, phase: "complete" }), 21)).toBe(false);
    expect(gate.snapshot).toBe(rematch);
  });

  test("account and room scope cannot be replaced by a fresher reply", () => {
    const gate = new DuelFlowResponseGate();
    gate.accept(snapshot(), 1);
    expect(gate.accept(snapshot({ meUserId: FRIEND }), 100)).toBe(false);
    expect(gate.accept(snapshot({ roomId: FRIEND }), 101)).toBe(false);
    expect(gate.snapshot?.meUserId).toBe(USER);
    expect(gate.snapshot?.roomId).toBe(ROOM);
  });
});

describe("shared deadline and game instructions", () => {
  const timed = snapshot({ phase: "countdown", startsAt: new Date(START).toISOString(), endsAt: new Date(START + 20_000).toISOString() });
  test("clients joining the same countdown derive time from the server deadline", () => {
    expect(duelClock(timed, START - 4500)).toMatchObject({ beforeStart: true, countdown: 5, remaining: 20, ended: false });
    expect(duelClock(timed, START)).toMatchObject({ beforeStart: false, countdown: 0, remaining: 20 });
    expect(duelClock(timed, START + 7100).remaining).toBe(13);
    expect(duelClock(timed, START + 20_000)).toMatchObject({ remaining: 0, ended: true });
    expect(duelClock(timed, START + 25_000)).toMatchObject({ remaining: 0, ended: true });
  });

  test("instructions use the current user's locked choice rather than array order", () => {
    const value = snapshot();
    value.players[0].choice = "down";
    value.players.reverse();
    expect(duelCue(value)).toBe("Down · Paper");
  });

  test("One More shows the full server sequence without inventing completed moves", () => {
    const value = snapshot({ gameId: "one-more", roundNumber: 3, roundCount: 5 });
    value.config.sequence = ["down", "stand", "sit"];
    expect(duelCue(value)).toBe("Down → Stand → Sit");
    expect(value.score).toBeNull();
  });

  test("Just Right's recording instruction hides the target time", () => {
    const value = snapshot({ gameId: "just-right" });
    value.config.stance = "down";
    value.config.targetSeconds = 7;
    expect(duelCue(value)).toBe("Down, then release");
    expect(duelCue(value)).not.toContain("7");
  });

  test("Pawrange uses the agreed object at this stage, preserving user input", () => {
    const value = snapshot({ gameId: "pawrange", roundNumber: 2 });
    value.config.objects = ["Small rope", "Blue soft ring", "Large plush"];
    expect(duelCue(value)).toBe("Blue soft ring");
  });
});

test("the RPC binds mutation metadata to the room and expected round without uploading a local file", async () => {
  const abortSignal = jest.fn().mockResolvedValue({ data: snapshot(), error: null });
  const rpc = jest.fn().mockReturnValue({ abortSignal });
  const payload = { recordingId: SECOND_ROUND, durationSeconds: 24 };
  const result = await requestDuelFlow({ rpc } as unknown as SupabaseClient, ROOM, USER, "submit", ROUND, payload);
  expect(rpc).toHaveBeenCalledWith("duel_flow_action", {
    target_room_id: ROOM, action_name: "submit", expected_round_id: ROUND, action_payload: payload,
  });
  expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
  expect(result.snapshot.score).toBeNull();
});
