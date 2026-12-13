import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DUEL_TURN_GAMES, canSubmitDuelDevResult, duelTurnClock, duelTurnCue, duelTurnLeaders,
  shouldInterruptDuelTurn, type DuelTurnSnapshot,
} from "../features/game/duel/duelTurn";
import {
  DuelTurnResponseGate, duelTurnError, duelTurnTerminal, parseDuelTurn, requestDuelTurn,
} from "../features/game/duel/duelTurnApi";
import { createDuelDevResult, duelVerification } from "../features/game/duel/duelTurnVerdict";

const ME = "11111111-1111-4111-8111-111111111111";
const FRIEND = "22222222-2222-4222-8222-222222222222";
const ROOM = "33333333-3333-4333-8333-333333333333";
const MATCH = "44444444-4444-4444-8444-444444444444";
const TURN = "55555555-5555-4555-8555-555555555555";
const NEXT_TURN = "66666666-6666-4666-8666-666666666666";
const REMATCH = "77777777-7777-4777-8777-777777777777";
const OUTSIDER = "88888888-8888-4888-8888-888888888888";
const START = Date.parse("2026-11-14T12:00:03.000Z");
const snapshot = (patch: Partial<DuelTurnSnapshot> = {}): DuelTurnSnapshot => ({
  roomId: ROOM, matchId: MATCH, turnId: TURN, gameId: "one-more", phase: "setup", revision: 1,
  serverTime: "2026-11-14T12:00:00.000Z", hostUserId: ME, meUserId: ME, activeUserId: ME, nextUserId: FRIEND,
  roundNumber: 1, roundCount: 5, turnNumber: 1, turnCount: 10, startsAt: null, endsAt: null,
  config: { sequence: ["sit"], stance: "sit", targetSeconds: 0, objects: [] },
  players: [ME, FRIEND].map((userId, index) => ({ userId, dogId: userId, name: index ? "Bean" : "Rumi", slot: index + 1,
    ready: false, score: 0, completedTurns: 0 })),
  outcome: null, verificationMode: "development", competitive: false, ...patch,
});
const playing = (patch: Partial<DuelTurnSnapshot> = {}) => snapshot({ phase: "playing",
  startsAt: new Date(START).toISOString(), endsAt: new Date(START + 20000).toISOString(), ...patch });
const timing = (patch: Partial<DuelTurnSnapshot> = {}) => playing({ gameId: "just-right", roundCount: 3, turnCount: 6,
  config: { sequence: [], stance: "sit", targetSeconds: 3, objects: [] }, ...patch });

describe("turn snapshot boundary", () => {
  test.each(DUEL_TURN_GAMES)("accepts %s only as development gameplay", gameId => {
    const value = snapshot({ gameId, roundCount: gameId === "one-more" ? 5 : 3, turnCount: gameId === "one-more" ? 10 : 6 });
    expect(parseDuelTurn(value, ROOM, ME)).toMatchObject({ gameId, verificationMode: "development", competitive: false });
  });

  test.each(["rock-paper-woof", "paws-says"])("does not revive unavailable game %s", gameId => {
    expect(() => parseDuelTurn({ ...snapshot(), gameId }, ROOM, ME)).toThrow();
  });

  test("rejects another room, account or foreign actor even with otherwise valid data", () => {
    expect(() => parseDuelTurn(snapshot(), OUTSIDER, ME)).toThrow("DUEL_TURN_INVALID_RESPONSE");
    expect(() => parseDuelTurn(snapshot(), ROOM, FRIEND)).toThrow("DUEL_TURN_INVALID_RESPONSE");
    for (const field of ["hostUserId", "activeUserId", "nextUserId"] as const) {
      expect(() => parseDuelTurn(snapshot({ [field]: OUTSIDER }), ROOM, ME)).toThrow("DUEL_TURN_INVALID_RESPONSE");
    }
  });

  test("requires two distinct participants and slots with a different next participant", () => {
    const duplicateUser = snapshot(); duplicateUser.players[1] = { ...duplicateUser.players[0], slot: 2 };
    const duplicateSlot = snapshot(); duplicateSlot.players[1].slot = 1;
    expect(() => parseDuelTurn(duplicateUser, ROOM, ME)).toThrow();
    expect(() => parseDuelTurn(duplicateSlot, ROOM, ME)).toThrow();
    expect(() => parseDuelTurn(snapshot({ nextUserId: ME }), ROOM, ME)).toThrow();
    expect(() => parseDuelTurn({ ...snapshot(), players: [snapshot().players[0]] }, ROOM, ME)).toThrow();
  });

  test.each([
    { turnNumber: 3, roundNumber: 1 }, { turnNumber: 2, roundNumber: 2 }, { turnCount: 8 },
    { roundCount: 3, turnCount: 6 }, { turnNumber: 7, roundNumber: 4, gameId: "pawrange", roundCount: 3, turnCount: 6 },
  ])("rejects inconsistent shared stages or turn limits: %j", patch => {
    expect(() => parseDuelTurn({ ...snapshot(), ...patch }, ROOM, ME)).toThrow();
  });

  test.each([
    { startsAt: new Date(START).toISOString(), endsAt: null },
    { startsAt: null, endsAt: new Date(START + 20000).toISOString() },
    { endsAt: new Date(START + 19999).toISOString() },
    { endsAt: new Date(START - 20000).toISOString() },
    { startsAt: null, endsAt: null },
  ])("rejects invalid active-turn deadlines: %j", patch => {
    expect(() => parseDuelTurn({ ...playing(), ...patch }, ROOM, ME)).toThrow("DUEL_TURN_INVALID_TIMELINE");
  });

  test("development outcomes cannot masquerade as verified or competitive results", () => {
    const result = { userId: ME, result: "pass", measuredMs: null, errorMs: null, points: 1, source: "dev" };
    const current = snapshot({ phase: "turn_result", outcome: result as DuelTurnSnapshot["outcome"] });
    expect(parseDuelTurn(current, ROOM, ME).outcome?.source).toBe("dev");
    expect(() => parseDuelTurn({ ...current, outcome: { ...result, source: "ai" } }, ROOM, ME)).toThrow();
    expect(() => parseDuelTurn({ ...current, competitive: true }, ROOM, ME)).toThrow();
    expect(() => parseDuelTurn({ ...current, verificationMode: "verified" }, ROOM, ME)).toThrow();
    expect(() => parseDuelTurn({ ...current, outcome: { ...result, userId: FRIEND } }, ROOM, ME)).toThrow();
  });
});

describe("current participant and explicit development outcomes", () => {
  test.each(["setup", "handoff", "countdown", "turn_result", "complete", "interrupted"] as const)(
    "%s cannot submit a development result", phase => {
      const value = snapshot({ phase });
      expect(canSubmitDuelDevResult(value)).toBe(false);
      expect(() => createDuelDevResult(value, "pass")).toThrow("DUEL_TURN_NOT_YOUR_TURN");
    });

  test.each(["playing", "awaiting_result"] as const)("only the active participant can submit in %s", phase => {
    expect(canSubmitDuelDevResult(playing({ phase }))).toBe(true);
    const spectator = playing({ phase, activeUserId: FRIEND, nextUserId: ME });
    expect(canSubmitDuelDevResult(spectator)).toBe(false);
    expect(() => createDuelDevResult(spectator, "pass")).toThrow("DUEL_TURN_NOT_YOUR_TURN");
  });

  test("manual payload supplies an idempotency key, never client points or a fabricated AI source", () => {
    const value = createDuelDevResult(playing(), "pass");
    expect(value).toEqual({ requestId: expect.stringMatching(/^[0-9a-f-]{36}$/i), result: "pass" });
    expect(duelVerification).toEqual({ mode: "development", aiAvailable: false, competitive: false });
    const next = createDuelDevResult(playing(), "fail");
    expect(next.requestId).not.toBe(value.requestId);
  });

  test.each([0, 3000, 20000])("Just Right accepts explicit integer timing %i ms", measuredMs => {
    expect(createDuelDevResult(timing(), "timed", measuredMs)).toMatchObject({ result: "timed", measuredMs });
  });

  test.each([undefined, NaN, Infinity, -1, 20001, 3000.5])("Just Right rejects invalid timing %s", measuredMs => {
    expect(() => createDuelDevResult(timing(), "timed", measuredMs)).toThrow("DUEL_TURN_INVALID_RESULT");
  });

  test("game-specific judgment types cannot leak into another scoring rule", () => {
    expect(() => createDuelDevResult(timing(), "pass")).toThrow("DUEL_TURN_INVALID_RESULT");
    expect(createDuelDevResult(timing(), "fail").result).toBe("fail");
    expect(() => createDuelDevResult(playing(), "timed", 3000)).toThrow("DUEL_TURN_INVALID_RESULT");
    expect(() => createDuelDevResult(playing({ gameId: "pawrange" }), "pass", 3000)).toThrow("DUEL_TURN_INVALID_RESULT");
  });

  test.each(["countdown", "playing"] as const)("backgrounding active %s interrupts; spectator backgrounding does not", phase => {
    const value = playing({ phase });
    expect(shouldInterruptDuelTurn(value, ME)).toBe(true);
    expect(shouldInterruptDuelTurn(value, FRIEND)).toBe(false);
  });

  test.each(["setup", "handoff", "awaiting_result", "turn_result", "complete", "interrupted"] as const)(
    "backgrounding after/before an active attempt does not overwrite %s", phase => {
      expect(shouldInterruptDuelTurn(snapshot({ phase }), ME)).toBe(false);
    });
});

describe("turn clock, instructions and scoreboard", () => {
  test("joining late derives the current countdown/progress from shared deadlines", () => {
    const value = playing({ phase: "countdown" });
    expect(duelTurnClock(value, START - 2500)).toEqual({ beforeStart: true, countdown: 3, remaining: 20, ended: false });
    expect(duelTurnClock(value, START + 7100)).toEqual({ beforeStart: false, countdown: 0, remaining: 13, ended: false });
    expect(duelTurnClock(value, START + 22000)).toEqual({ beforeStart: false, countdown: 0, remaining: 0, ended: true });
  });

  test("One More preserves the server's command order rather than adding client randomness", () => {
    const value = snapshot(); value.config.sequence = ["down", "stand", "sit"];
    expect(duelTurnCue(value)).toBe("Down → Stand → Sit");
  });

  test("Just Right hides target duration from the active performance cue", () => {
    const value = timing(); value.config.stance = "down"; value.config.targetSeconds = 7;
    expect(duelTurnCue(value)).toBe("Down, then release");
    expect(duelTurnCue(value)).not.toContain("7");
  });

  test("Pawrange names the shared stage's actual object", () => {
    const value = snapshot({ gameId: "pawrange", roundNumber: 2, roundCount: 3, turnNumber: 3, turnCount: 6 });
    value.config.objects = ["Soft ball", "Blue fabric ring", "Large plush"];
    expect(duelTurnCue(value)).toBe("Bring back Blue fabric ring");
  });

  test("unfinished rounds have no leaders; final ties retain both participants", () => {
    const value = snapshot(); value.players[0].score = 4; value.players[1].score = 2;
    expect(duelTurnLeaders(value)).toEqual([]);
    value.phase = "complete";
    expect(duelTurnLeaders(value).map(player => player.userId)).toEqual([ME]);
    value.players[1].score = 4;
    expect(duelTurnLeaders(value).map(player => player.userId)).toEqual([ME, FRIEND]);
  });
});

describe("response races across turns and rematches", () => {
  test("a late previous-turn response cannot erase the latest score or handoff", () => {
    const gate = new DuelTurnResponseGate();
    gate.accept(snapshot({ revision: 7, phase: "turn_result" }), 2);
    const next = snapshot({ revision: 8, phase: "handoff", turnId: NEXT_TURN, turnNumber: 2, activeUserId: FRIEND, nextUserId: ME });
    gate.accept(next, 3);
    expect(gate.accept(snapshot({ revision: 7, phase: "playing" }), 4)).toBe(false);
    expect(gate.snapshot).toBe(next);
  });

  test("an equal revision cannot switch turn ID or use an older request's clock sample", () => {
    const gate = new DuelTurnResponseGate(), current = snapshot({ revision: 8 }); gate.accept(current, 9);
    expect(gate.accept(snapshot({ revision: 8, turnId: NEXT_TURN }), 10)).toBe(false);
    expect(gate.accept(snapshot({ revision: 8, serverTime: "2026-11-14T11:59:00.000Z" }), 8)).toBe(false);
    expect(gate.snapshot).toBe(current);
  });

  test("a retired match cannot return even if its request sequence is higher", () => {
    const gate = new DuelTurnResponseGate(); gate.accept(snapshot({ revision: 90 }), 20);
    const current = snapshot({ matchId: REMATCH, turnId: NEXT_TURN });
    expect(gate.accept(current, 21)).toBe(true);
    expect(gate.accept(snapshot({ revision: 91 }), 22)).toBe(false);
    expect(gate.snapshot).toBe(current);
  });

  test("another account or room cannot replace current state through a fresher reply", () => {
    const gate = new DuelTurnResponseGate(), current = snapshot(); gate.accept(current, 1);
    expect(gate.accept(snapshot({ meUserId: FRIEND }), 100)).toBe(false);
    expect(gate.accept(snapshot({ roomId: OUTSIDER }), 101)).toBe(false);
    expect(gate.snapshot).toBe(current);
  });
});

describe("turn RPC transport", () => {
  test("a retry preserves its request ID and expected turn without uploading evidence", async () => {
    const abortSignal = jest.fn().mockResolvedValue({ data: playing(), error: null });
    const rpc = jest.fn().mockReturnValue({ abortSignal });
    const client = { rpc } as unknown as SupabaseClient;
    const payload = createDuelDevResult(playing(), "pass");
    await requestDuelTurn(client, ROOM, ME, "dev_result", TURN, payload);
    await requestDuelTurn(client, ROOM, ME, "dev_result", TURN, payload);
    expect(rpc).toHaveBeenNthCalledWith(1, "duel_turn_action", {
      target_room_id: ROOM, action_name: "dev_result", expected_turn_id: TURN, action_payload: payload,
    });
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
    expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
  });

  test("transport surfaces the server rejection rather than returning a success-shaped snapshot", async () => {
    const rejection = { message: "DUEL_TURN_NOT_YOUR_TURN" };
    const rpc = jest.fn().mockReturnValue({ abortSignal: jest.fn().mockResolvedValue({ data: playing(), error: rejection }) });
    await expect(requestDuelTurn({ rpc } as unknown as SupabaseClient, ROOM, ME, "start", TURN)).rejects.toBe(rejection);
    expect(duelTurnError(rejection)).toContain("friend’s turn");
    expect(duelTurnTerminal(rejection)).toBe(false);
    expect(duelTurnTerminal({ message: "DUEL_GAME_PAUSED" })).toBe(true);
  });

  test("caller cancellation propagates to the in-flight RPC", async () => {
    const caller = new AbortController();
    let receivedSignal: AbortSignal | null = null;
    const rpc = jest.fn().mockReturnValue({ abortSignal: (signal: AbortSignal) => {
      receivedSignal = signal;
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
    } });
    const pending = requestDuelTurn({ rpc } as unknown as SupabaseClient, ROOM, ME, "get", null, {}, caller.signal);
    caller.abort();
    await expect(pending).rejects.toThrow("aborted");
    expect(receivedSignal!.aborted).toBe(true);
  });
});
