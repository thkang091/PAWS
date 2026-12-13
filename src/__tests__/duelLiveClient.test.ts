import { DuelLiveGate, DuelLiveSocket, duelLiveClockSample, duelLiveEndpoint, parseDuelLive, requestDuelLive,
  type DuelLiveClock, type DuelLiveSnapshot, type LiveSocketEvent } from "../features/game/duel/duelLiveClient";
import { createDuelLiveState, reduceDuelLive, toDuelLiveSnapshot } from "../../supabase/functions/_shared/duel-live-rules";
import type { DuelLiveEnvironment, DuelLiveGame, DuelLiveMode, DuelLiveObservation, DuelLivePose } from "../../supabase/functions/_shared/duel-live-contract";

const uuid = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
const ROOM = uuid(1), USER = uuid(2), FRIEND = uuid(3), TURN = uuid(101), EPOCH = uuid(102);
const ENDPOINT = "https://example.supabase.co/functions/v1/duel-live";

function game(gameId: DuelLiveGame = "pawrange", mode: DuelLiveMode = "ai") {
  let serial = 200;
  const env: DuelLiveEnvironment = { now: 100000, id: () => uuid(++serial), randomInt: () => 0 };
  let state = createDuelLiveState({ roomId: ROOM, launchId: uuid(4), hostUserId: USER, gameId,
    players: [{ userId: USER, dogId: uuid(5), name: "Dog A", slot: 1 }, { userId: FRIEND, dogId: uuid(6), name: "Dog B", slot: 2 }] }, mode, env);
  state.turnId = TURN;
  const snapshot = () => toDuelLiveSnapshot(state, USER, env.now);
  function command(user: string, value: Parameters<typeof reduceDuelLive>[2]) {
    state = reduceDuelLive(state, user, value, env);
    expect(parseDuelLive(snapshot(), ROOM, USER, mode)).toEqual(snapshot());
  }
  function observation(posture: DuelLiveObservation["posture"], extra: Partial<DuelLiveObservation> = {}) {
    command(state.activeUserId, { action: "dev_observation", observation: { visibility: "clear", posture, ...extra }, capturedAtMs: env.now });
    env.now += 1000;
  }
  return { env, snapshot, command, observation, get state() { return state; } };
}

describe("Duel public snapshots agree with the authoritative reducer", () => {
  test.each(["one-more", "just-right", "pawrange"] as const)("%s snapshots parse from preparation through final results", gameId => {
    const g = game(gameId, "dev");
    expect(parseDuelLive(g.snapshot(), ROOM, USER, "dev")).toEqual(g.snapshot());
    let attempts = 0;
    while (g.state.phase !== "complete" && attempts++ < 20) {
      if (gameId === "pawrange") {
        g.command(g.state.activeUserId, { action: "verify", requestId: `verify-${attempts}` });
        g.observation("unknown", { mouthRelation: "held_in_mouth", humanSupport: "not_observed", objectDescription: "Cloth toy",
          sizeLower: 2, sizeUpper: 3, sizeBasis: "object_absolute_estimate" });
      } else {
        const choice: DuelLivePose = g.state.internal.chain.at(-1) === "sit" ? "down" : "sit";
        // The next participant can already be ready; handover then starts the
        // next countdown without another Prepare request.
        if (g.state.phase === "preparing") g.command(g.state.activeUserId, { action: "prepare", ...(gameId === "one-more" ? { choice } : {}) });
        if (!g.state.initialReady) g.command(g.state.nextUserId!, { action: "prepare", ...(gameId === "one-more" ? { choice: "stand" } : {}) });
        const starts = g.state.startsAt!;
        if (gameId === "one-more") {
          g.env.now = starts + 100;
          for (const pose of [...g.state.config.sequence]) { g.observation(pose); g.observation(pose); }
        } else {
          g.env.now = starts - 500; g.observation("stand");
          for (let hold = 0; hold < g.state.config.targetSeconds!; hold++) g.observation(g.state.config.stance);
          g.observation("stand"); g.observation("stand");
        }
      }
    }
    expect(g.state.phase).toBe("complete");
    expect(g.snapshot().records.length).toBeGreaterThan(0);
    expect(parseDuelLive({ ...g.snapshot(), internal: { secret: true } }, ROOM, USER)).not.toHaveProperty("internal");
  });

  test("room, membership, mode, timeline and result relationships are checked", () => {
    const s = game().snapshot();
    expect(() => parseDuelLive(s, uuid(99), USER)).toThrow();
    expect(() => parseDuelLive(s, ROOM, uuid(99))).toThrow();
    expect(() => parseDuelLive(s, ROOM, USER, "dev")).toThrow();
    expect(() => parseDuelLive({ ...s, players: [s.players[0], s.players[0]] }, ROOM, USER)).toThrow();
    expect(() => parseDuelLive({ ...s, startsAt: 42 }, ROOM, USER)).toThrow();
    expect(() => parseDuelLive({ ...s, phase: "complete" }, ROOM, USER)).toThrow();
    expect(() => parseDuelLive({ ...s, progress: { ...s.progress, index: 4, total: 1 } }, ROOM, USER)).toThrow();
  });

  test("a private object photo cannot reference another room or escape its match prefix", () => {
    const g = game("pawrange", "dev"); g.command(USER, { action: "skip" });
    const s = g.snapshot(), original = s.records[0];
    const validPath = `${ROOM}/${s.matchId}/${original.turnId}/verify-id/photo.jpg`;
    const photo = { ...original, imagePath: validPath };
    expect(parseDuelLive({ ...s, records: [photo], lastResult: photo }, ROOM, USER).lastResult?.imagePath).toBe(validPath);
    for (const imagePath of [`${uuid(99)}/${s.matchId}/photo.jpg`, validPath.replace("photo.jpg", "../photo.jpg"), `${validPath}?token=bad`]) {
      const bad = { ...original, imagePath };
      expect(() => parseDuelLive({ ...s, records: [bad], lastResult: bad }, ROOM, USER)).toThrow();
    }
  });
});

describe("Duel snapshot response ordering", () => {
  test("server revisions win races but equal-revision mutations and old clocks do not", () => {
    const gate = new DuelLiveGate(), s = game().snapshot();
    expect(gate.accept({ ...s, revision: 5 }, 5)).toBe(true);
    expect(gate.accept({ ...s, revision: 4 }, 6)).toBe(false);
    expect(gate.accept({ ...s, revision: 6 }, 3)).toBe(true);
    expect(gate.accept({ ...s, revision: 6, phase: "verifying" }, 7)).toBe(false);
    expect(gate.accept({ ...s, revision: 6, serverNow: s.serverNow - 1 }, 7)).toBe(false);
    expect(gate.accept({ ...s, revision: 6, serverNow: s.serverNow + 50 }, 7)).toBe(true);
  });

  test("retired turns and matches cannot be revived even by a numerically newer callback", () => {
    const gate = new DuelLiveGate(), s = game().snapshot();
    gate.accept(s, 1);
    const nextTurn = { ...s, turnId: uuid(110), revision: 2, turnNumber: 2 };
    expect(gate.accept(nextTurn, 2)).toBe(true);
    expect(gate.accept({ ...s, revision: 99 }, 100)).toBe(false);
    const nextMatch = { ...s, matchId: uuid(111), launchId: uuid(112), turnId: uuid(113) };
    expect(gate.accept(nextMatch, 3)).toBe(true);
    expect(gate.accept({ ...nextTurn, revision: 999 }, 1000)).toBe(false);
    expect(gate.snapshot?.matchId).toBe(nextMatch.matchId);
  });

  test("a socket can deliver its turn's outcome once and cannot alter a later turn", () => {
    const gate = new DuelLiveGate(), s = game().snapshot(), source = { matchId: s.matchId, turnId: s.turnId };
    gate.accept(s, 1);
    const outcome = { ...s, revision: 2, turnId: uuid(110), turnNumber: 2 };
    expect(gate.accept(outcome, 2, source)).toBe(true);
    expect(gate.accept({ ...outcome, revision: 3 }, 3, source)).toBe(false);
    expect(gate.accept({ ...outcome, matchId: uuid(120), revision: 1 }, 4, source)).toBe(false);
  });

  test("match identity and completed matches cannot change beneath a revision", () => {
    const gate = new DuelLiveGate(), s = game().snapshot(); gate.accept(s, 1);
    expect(gate.accept({ ...s, revision: 2, roomId: uuid(99) }, 2)).toBe(false);
    expect(gate.accept({ ...s, revision: 2, mode: "dev" }, 2)).toBe(false);
    expect(gate.accept({ ...s, revision: 2, gameId: "one-more" }, 2)).toBe(false);
    expect(gate.accept({ ...s, revision: 2, launchId: uuid(99) }, 2)).toBe(false);
    expect(gate.accept({ ...s, revision: 2, phase: "complete", result: { winnerIds: [USER], reason: "complete" } }, 2)).toBe(true);
    expect(gate.accept({ ...s, revision: 3 }, 3)).toBe(false);
  });
});

describe("Duel HTTP clock calibration during socket races", () => {
  test("clock stays fresh beyond ten seconds even when every HTTP revision loses to a socket", () => {
    const gate = new DuelLiveGate(), initial = game().snapshot();
    gate.accept(initial, 1);
    let clock: DuelLiveClock | null = null;
    for (let poll = 1; poll <= 12; poll++) {
      const stamp = initial.serverNow + poll * 1250;
      const socketState = { ...initial, revision: poll * 2 + 1, serverNow: stamp + 100 };
      expect(gate.accept(socketState, poll * 2 + 1)).toBe(true);
      const response = { snapshot: { ...socketState, revision: socketState.revision - 1, serverNow: stamp },
        received: poll * 1250 + 200, roundTripMs: 200 };
      expect(gate.accept(response.snapshot, poll * 2)).toBe(false);
      clock = duelLiveClockSample(response, gate.snapshot, clock, response.received + 1);
      expect(clock).toEqual({ local: response.received, server: stamp + 100, uncertainty: 200, sampleServerNow: stamp });
      expect(gate.snapshot).toBe(socketState);
    }
    expect(clock!.local).toBeGreaterThan(15000);
  });

  test.each([
    ["room", { roomId: uuid(900) }], ["launch", { launchId: uuid(901) }], ["match", { matchId: uuid(902) }],
    ["turn", { turnId: uuid(903) }], ["mode", { mode: "dev" }], ["game", { gameId: "one-more" }],
  ] as [string, Partial<DuelLiveSnapshot>][])("retired or mismatched %s cannot move the clock", (_name, change) => {
    const current = game().snapshot();
    const previous = duelLiveClockSample({ snapshot: current, received: 1000, roundTripMs: 100 }, current, null, 1001)!;
    const response = { snapshot: { ...current, ...change, serverNow: current.serverNow + 1000 }, received: 2000, roundTripMs: 100 };
    expect(duelLiveClockSample(response, current, previous, 2001)).toBeNull();
    expect(previous.local).toBe(1000);
  });

  test("delayed, high latency, replayed and nonfinite samples cannot extend clock lifetime", () => {
    const current = game().snapshot();
    const previous = duelLiveClockSample({ snapshot: current, received: 1000, roundTripMs: 100 }, current, null, 1001)!;
    const response = { snapshot: { ...current, serverNow: current.serverNow + 1000 }, received: 2000, roundTripMs: 100 };
    expect(duelLiveClockSample(response, null, previous, 2001)).toBeNull();
    expect(duelLiveClockSample(response, current, previous, 5001)).toBeNull();
    expect(duelLiveClockSample(response, current, previous, 1999)).toBeNull();
    for (const roundTripMs of [-1, 3001, NaN, Infinity]) {
      expect(duelLiveClockSample({ ...response, roundTripMs }, current, previous, 2001)).toBeNull();
    }
    expect(duelLiveClockSample({ ...response, received: 900 }, current, previous, 2001)).toBeNull();
    expect(duelLiveClockSample({ ...response, snapshot: current }, current, previous, 2001)).toBeNull();
    expect(duelLiveClockSample({ ...response, snapshot: { ...current, serverNow: current.serverNow - 3001 } }, current, null, 2001)).toBeNull();
  });
});

describe("Duel authenticated HTTP transport", () => {
  const options = () => ({ endpoint: ENDPOINT, roomId: ROOM, userId: USER, accessToken: "test-access-token", apiKey: "test-public-key", command: { action: "get" } as const, mode: "ai" as const });

  test("production ignores endpoint overrides; HTTP is explicit loopback development only", () => {
    expect(duelLiveEndpoint("https://example.supabase.co", "https://other.test", false)).toBe(ENDPOINT);
    expect(duelLiveEndpoint("https://example.supabase.co", "http://localhost:54321/functions/v1/duel-live", true)).toMatch(/^http:\/\/localhost:/);
    for (const endpoint of ["http://other.test/path", "https://user:pass@example.test/path", "https://example.test/path?token=x", "https://example.test/path#x", "file:///tmp/test"]) {
      expect(() => duelLiveEndpoint("https://example.supabase.co", endpoint, true)).toThrow("INVALID_ENDPOINT");
    }
  });

  test("tokens stay out of URL/body and redirects and browser cookies are disabled", async () => {
    const fetcher = jest.fn(async () => new Response(JSON.stringify({ snapshot: game().snapshot() }), { status: 200 }));
    await requestDuelLive({ ...options(), fetcher: fetcher as typeof fetch });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(ENDPOINT);
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-access-token", apikey: "test-public-key" });
    expect(init).toMatchObject({ redirect: "error", credentials: "omit", cache: "no-store" });
    expect(String(init.body)).not.toMatch(/test-access-token|test-public-key/);
    expect(JSON.parse(String(init.body))).toEqual({ roomId: ROOM, command: { action: "get" }, mode: "ai" });
  });

  test("invalid credential/endpoint never reaches fetch, and pre-aborted work never starts", async () => {
    const fetcher = jest.fn(), controller = new AbortController(); controller.abort();
    await expect(requestDuelLive({ ...options(), endpoint: "http://example.test", fetcher })).rejects.toThrow("INVALID_ENDPOINT");
    await expect(requestDuelLive({ ...options(), accessToken: "secret\r\nInjected: bad", fetcher })).rejects.toThrow("AUTH_REQUIRED");
    await expect(requestDuelLive({ ...options(), signal: controller.signal, fetcher })).rejects.toThrow("CANCELLED");
    expect(fetcher).not.toHaveBeenCalled();
  });

  test("a late response after abort is discarded even when transport ignores AbortSignal", async () => {
    const controller = new AbortController(); let respond!: (response: Response) => void;
    const fetcher = jest.fn(() => new Promise<Response>(resolve => { respond = resolve; }));
    const pending = requestDuelLive({ ...options(), signal: controller.signal, fetcher });
    controller.abort(); respond(new Response(JSON.stringify({ snapshot: game().snapshot() })));
    await expect(pending).rejects.toThrow("CANCELLED");
  });

  test("redirected, malformed, wrong-mode and server error responses fail closed", async () => {
    const response = (body: string, status = 200) => async () => new Response(body, { status });
    await expect(requestDuelLive({ ...options(), fetcher: response("null") })).rejects.toThrow("INVALID_RESPONSE");
    await expect(requestDuelLive({ ...options(), fetcher: response("missing", 404) })).rejects.toThrow("NOT_DEPLOYED");
    await expect(requestDuelLive({ ...options(), fetcher: response(JSON.stringify({ snapshot: game("pawrange", "dev").snapshot() })) })).rejects.toThrow();
    await expect(requestDuelLive({ ...options(), fetcher: response(JSON.stringify({ error: "DUEL_ROOM_CLOSED" }), 409) })).rejects.toThrow("DUEL_ROOM_CLOSED");
    const redirected = new Response(JSON.stringify({ snapshot: game().snapshot() }));
    Object.defineProperty(redirected, "redirected", { value: true });
    await expect(requestDuelLive({ ...options(), fetcher: async () => redirected })).rejects.toThrow("INVALID_RESPONSE");
  });
});

class FakeSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  sent: Record<string, unknown>[] = [];
  send(text: string) { this.sent.push(JSON.parse(text)); }
  open() { this.readyState = 1; this.onopen?.(); }
  receive(value: unknown) { this.onmessage?.({ data: JSON.stringify(value) }); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.(); }
}
function socketHarness() {
  const raw = new FakeSocket(), events: LiveSocketEvent[] = [], closed = jest.fn();
  const factory = jest.fn(() => raw as unknown as WebSocket);
  const socket = new DuelLiveSocket({ endpoint: ENDPOINT, accessToken: "private-access-token", roomId: ROOM, turnId: TURN,
    factory, onEvent: event => events.push(event), onClose: closed });
  const snapshot = game().snapshot();
  const ready = () => { socket.connect(); raw.open(); raw.receive({ type: "ready", epoch: EPOCH, serverNowMs: snapshot.serverNow, snapshot }); };
  const frame = (seq = 1) => ({ seq, capturedAtMs: 100000 + seq * 1100, uncertaintyMs: 40, jpegBase64: "/9j/" + "A".repeat(40), width: 640, height: 480 });
  return { raw, events, closed, socket, factory, snapshot, ready, frame };
}

describe("Duel socket lifecycle and evidence backpressure", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

  test("auth is sent after opening, never in URL, and frames wait for server readiness", () => {
    const h = socketHarness(); h.socket.connect();
    expect(h.factory).toHaveBeenCalledWith(ENDPOINT.replace("https:", "wss:"));
    expect(h.raw.sent).toEqual([]); expect(h.socket.send(h.frame())).toBe(false);
    h.raw.open(); expect(h.raw.sent[0]).toEqual({ type: "auth", accessToken: "private-access-token", roomId: ROOM, turnId: TURN });
    expect(h.socket.send(h.frame())).toBe(false);
    h.raw.receive({ type: "ready", epoch: EPOCH, serverNowMs: 100000, snapshot: h.snapshot });
    expect(h.socket.ready).toBe(true); expect(h.socket.send(h.frame())).toBe(true);
    h.socket.close();
  });

  test("one pending frame, matching acknowledgement and spacing are required; no replay", () => {
    const h = socketHarness(); h.ready();
    expect(h.socket.send(h.frame(1))).toBe(true);
    jest.advanceTimersByTime(1100);
    expect(h.socket.send(h.frame(2))).toBe(false);
    h.raw.receive({ type: "frame_ack", seq: 99, status: "accepted" }); expect(h.socket.available).toBe(false);
    h.raw.receive({ type: "frame_ack", seq: 1, status: "accepted" });
    expect(h.socket.send(h.frame(1))).toBe(false);
    expect(h.socket.send({ ...h.frame(2), capturedAtMs: h.frame(1).capturedAtMs })).toBe(false);
    expect(h.socket.send(h.frame(2))).toBe(true);
    h.raw.receive({ type: "frame_ack", seq: 2, status: "busy" }); expect(h.socket.send(h.frame(3))).toBe(false);
    jest.advanceTimersByTime(1100); expect(h.socket.send(h.frame(3))).toBe(true);
    expect(h.raw.sent.filter(item => item.type === "frame")).toHaveLength(3);
    h.socket.close();
  });

  test("peer close is final: queued callbacks and reconnect cannot revive the socket", () => {
    const h = socketHarness(); h.ready(); const queued = h.raw.onmessage!;
    h.socket.send(h.frame()); h.raw.close(); const count = h.events.length;
    queued({ data: JSON.stringify({ type: "ready", epoch: uuid(999), serverNowMs: 100100, snapshot: h.snapshot }) });
    queued({ data: JSON.stringify({ type: "snapshot", snapshot: { ...h.snapshot, revision: 999 } }) });
    h.socket.connect(); expect(h.factory).toHaveBeenCalledTimes(1); expect(h.events).toHaveLength(count);
    expect(h.socket.send(h.frame(2))).toBe(false); expect(h.closed).toHaveBeenCalledTimes(1);
    h.socket.close(); expect(h.closed).toHaveBeenCalledTimes(1);
  });

  test("locally closing releases callbacks without requesting a reconnect", () => {
    const h = socketHarness(); h.ready(); h.socket.close(); h.socket.close(); jest.advanceTimersByTime(30000);
    expect(h.closed).not.toHaveBeenCalled(); expect(h.raw.onmessage).toBeNull(); expect(h.raw.readyState).toBe(3);
  });

  test.each([null, { type: "ready", epoch: "bad" }, { type: "frame_ack", seq: "1", status: "accepted" }])("malformed socket input closes safely (case %#)", value => {
    const h = socketHarness(); h.socket.connect(); h.raw.open();
    expect(() => h.raw.receive(value)).not.toThrow(); expect(h.closed).toHaveBeenCalledTimes(1); expect(h.socket.ready).toBe(false);
  });

  test("snapshots before authentication, a wrong turn's ready and duplicate epochs are rejected", () => {
    const before = socketHarness(); before.socket.connect(); before.raw.open(); before.raw.receive({ type: "snapshot", snapshot: before.snapshot });
    expect(before.events.some(event => event.type === "snapshot")).toBe(false); expect(before.closed).toHaveBeenCalledTimes(1);
    const wrong = socketHarness(); wrong.socket.connect(); wrong.raw.open();
    wrong.raw.receive({ type: "ready", epoch: EPOCH, serverNowMs: 100000, snapshot: { ...wrong.snapshot, turnId: uuid(999) } });
    expect(wrong.socket.ready).toBe(false);
    const duplicate = socketHarness(); duplicate.ready();
    duplicate.raw.receive({ type: "ready", epoch: uuid(999), serverNowMs: 100000, snapshot: duplicate.snapshot });
    expect(duplicate.closed).toHaveBeenCalledTimes(1);
  });

  test("turn outcome is delivered, then the socket retires before any late result", () => {
    const h = socketHarness(); h.ready(); const queued = h.raw.onmessage!;
    h.raw.receive({ type: "snapshot", seq: 1, snapshot: { ...h.snapshot, revision: 2, turnId: uuid(999), turnNumber: 2 } });
    expect(h.events.filter(event => event.type === "snapshot")).toHaveLength(1); expect(h.closed).toHaveBeenCalledTimes(1);
    queued({ data: JSON.stringify({ type: "snapshot", snapshot: { ...h.snapshot, revision: 3 } }) });
    expect(h.events.filter(event => event.type === "snapshot")).toHaveLength(1);
  });

  test("handshake and missing acknowledgement time out without replaying frames", () => {
    const opening = socketHarness(); opening.socket.connect(); jest.advanceTimersByTime(20000);
    expect(opening.events).toContainEqual({ type: "error", code: "DUEL_LIVE_CONNECT_TIMEOUT" }); expect(opening.closed).toHaveBeenCalledTimes(1);
    const pending = socketHarness(); pending.ready(); pending.socket.send(pending.frame()); jest.advanceTimersByTime(10000);
    expect(pending.events).toContainEqual({ type: "error", code: "DUEL_LIVE_FRAME_TIMEOUT" });
    expect(pending.closed).toHaveBeenCalledTimes(1); expect(pending.raw.sent.filter(item => item.type === "frame")).toHaveLength(1);
  });

  test("insecure URLs and invalid images never send credentials or image bytes", () => {
    const factory = jest.fn(), onEvent = jest.fn(), onClose = jest.fn();
    new DuelLiveSocket({ endpoint: "http://example.test", accessToken: "secret", roomId: ROOM, turnId: TURN, factory, onEvent, onClose }).connect();
    expect(factory).not.toHaveBeenCalled(); expect(onEvent).toHaveBeenCalledWith({ type: "error", code: "DUEL_LIVE_INVALID_ENDPOINT" });
    const h = socketHarness(); h.ready();
    expect(h.socket.send({ ...h.frame(), jpegBase64: "data:image/jpeg;base64,bad" })).toBe(false);
    expect(h.socket.send({ ...h.frame(), uncertaintyMs: 2001 })).toBe(false);
    expect(h.socket.send(h.frame(), "bad")).toBe(false);
    expect(h.raw.sent).toHaveLength(1); h.socket.close();
  });
});
