/// <reference types="node" />
import { randomUUID, webcrypto } from "node:crypto";
import { createDuelGeminiObserver, decodeDuelJpeg, parseDuelGeminiImage, parseDuelGeminiObservation,
  type DuelGeminiObserver, type DuelGeminiSocket, type DuelGeminiWindow } from "../../supabase/functions/_shared/duel-live-gemini";
import { createDuelLiveGateway, type DuelLiveGatewayDependencies } from "../../supabase/functions/duel-live/handler";
import { createDuelLiveState } from "../../supabase/functions/_shared/duel-live-rules";
import type { DuelLiveEnvironment, DuelLiveState, DuelLiveObservation } from "../../supabase/functions/_shared/duel-live-contract";

const ROOM = "11111111-1111-4111-8111-111111111111", USER = "22222222-2222-4222-8222-222222222222",
  FRIEND = "33333333-3333-4333-8333-333333333333", LAUNCH = "44444444-4444-4444-8444-444444444444";
const SECRET = "server-secret-not-for-clients";
const NOW = Date.parse("2026-11-17T12:00:00Z");
const observation: DuelLiveObservation = { visibility: "clear", posture: "unknown", mouthRelation: "held_in_mouth",
  humanSupport: "not_observed", objectDescription: "Cloth toy", sizeLower: 2, sizeUpper: 2,
  sizeBasis: "object_absolute_estimate", limitations: ["Coarse estimate"] };
function jpeg(width = 128, height = 128) {
  // Minimal SOF fixture tests transport container bounds, not image decoding or model accuracy.
  return Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255,
    3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xda, 0, 2, 1, 0xff, 0xd9]).toString("base64");
}
const image = (seq = 0, at = NOW) => ({ seq, capturedAtMs: at, uncertaintyMs: 20, jpegBase64: jpeg(), width: 128, height: 128 });
const window = (gameId: DuelGeminiWindow["gameId"] = "pawrange"): DuelGeminiWindow => ({ id: "window-1", gameId, image: image() });
class Socket implements DuelGeminiSocket {
  readyState = 0;
  onopen: DuelGeminiSocket["onopen"] = null;
  onmessage: DuelGeminiSocket["onmessage"] = null;
  onerror: DuelGeminiSocket["onerror"] = null;
  onclose: DuelGeminiSocket["onclose"] = null;
  sent: any[] = [];
  send(text: string) { this.sent.push(JSON.parse(text)); }
  open() { this.readyState = 1; this.onopen?.({}); }
  receive(value: unknown) { this.onmessage?.({ data: typeof value === "string" ? value : JSON.stringify(value) }); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.({}); }
}
const spin = async (condition: () => boolean) => {
  for (let count = 0; count < 100 && !condition(); count++) await new Promise(resolve => setTimeout(resolve, 0));
  if (!condition()) throw Error("Timed out waiting for test condition");
};

test("validates JPEG bytes, actual dimensions, timestamps and unexpected client fields", () => {
  expect(decodeDuelJpeg(jpeg()).width).toBe(128);
  expect(parseDuelGeminiImage(image(), NOW)).toEqual(image());
  for (const bad of [{ ...image(), width: 300 }, { ...image(), jpegBase64: "not-an-image" },
    { ...image(), capturedAtMs: NOW - 9000 }, { ...image(), capturedAtMs: NOW + 2000 },
    { ...image(), uncertaintyMs: -1 }, { ...image(), score: 100 }])
    expect(() => parseDuelGeminiImage(bad, NOW)).toThrow(/DUEL_LIVE_/);
});
test("strict observations belong to an exact window/frame and do not contain score authority", () => {
  const args = { ...observation, windowId: "window-1", frameSeq: 0 };
  expect(parseDuelGeminiObservation(args, window())).toEqual(observation);
  for (const bad of [{ ...args, frameSeq: 1 }, { ...args, windowId: "another" }, { ...args, score: 100 },
    { ...args, sizeBasis: "dog_relative" }, { ...args, sizeLower: 3, sizeUpper: 2 }, { ...args, sizeLower: 2, sizeUpper: null }])
    expect(() => parseDuelGeminiObservation(bad, window())).toThrow("DUEL_LIVE_INVALID_OBSERVATION");
  expect(parseDuelGeminiObservation({ ...args, sizeLower: null, sizeUpper: null, sizeBasis: null }, window()).sizeLower).toBeNull();
  expect(() => parseDuelGeminiObservation(args, window("one-more"))).toThrow("DUEL_LIVE_INVALID_OBSERVATION");
});

function providerHarness() {
  const socket = new Socket(); let time = NOW;
  const observer = createDuelGeminiObserver({ apiKey: SECRET, createSocket: () => socket, now: () => time });
  const opening = observer.open(); socket.open(); socket.receive({ setupComplete: {} });
  return { socket, observer, opening, advance: (ms: number) => { time += ms; } };
}
test("sets up real Live tool protocol, sends one ordered image and ACKs before finalizing", async () => {
  const h = providerHarness(); await h.opening;
  expect(h.socket.sent[0]).toMatchObject({ setup: { model: "models/gemini-3.8-live", generationConfig: { responseModalities: ["AUDIO"] },
    tools: [{ functionDeclarations: [{ name: "report_observation" }] }] } });
  expect(h.socket.sent[0].setup.generationConfig.responseSchema).toBeUndefined();
  let resolved = false;
  const result = h.observer.observe(window()).then(value => { resolved = true; return value; });
  expect(h.socket.sent[1].clientContent.turns[0].parts).toHaveLength(2);
  expect(h.socket.sent[1].clientContent.turns[0].parts[1].inlineData.mimeType).toBe("image/jpeg");
  h.socket.receive({ toolCall: { functionCalls: [{ id: "call-1", name: "report_observation", args: { ...observation, windowId: "window-1", frameSeq: 0 } }] } });
  await spin(() => h.socket.sent.length > 2); expect(resolved).toBe(false);
  expect(h.socket.sent[2]).toMatchObject({ toolResponse: { functionResponses: [{ id: "call-1", response: { status: "accepted_for_validation" } }] } });
  h.socket.receive({ serverContent: { turnComplete: true } });
  expect(await result).toEqual(observation); h.observer.close();
});
test.each(["cancellation", "interruption", "wrong-frame", "missing-tool"])("does not score %s provider responses", async variant => {
  const h = providerHarness(); await h.opening;
  const result = h.observer.observe(window());
  const rejection = expect(result).rejects.toThrow("DUEL_LIVE_INVALID_OBSERVATION");
  if (variant !== "missing-tool") h.socket.receive({ toolCall: { functionCalls: [{ id: "call-1", name: "report_observation",
    args: { ...observation, windowId: "window-1", frameSeq: variant === "wrong-frame" ? 2 : 0 } }] } });
  if (variant === "cancellation") h.socket.receive({ toolCallCancellation: { ids: ["call-1"] } });
  h.socket.receive({ serverContent: { turnComplete: true, ...(variant === "interruption" ? { interrupted: true } : {}) } });
  await rejection; h.observer.close();
});
test("does not overlap model requests or exceed one image per second", async () => {
  const h = providerHarness(); await h.opening;
  const first = h.observer.observe(window());
  await expect(h.observer.observe(window())).rejects.toThrow("DUEL_LIVE_BUSY");
  h.socket.receive({ toolCall: { functionCalls: [{ id: "call-1", name: "report_observation", args: { ...observation, windowId: "window-1", frameSeq: 0 } }] } });
  h.socket.receive({ serverContent: { turnComplete: true } }); await first;
  await expect(h.observer.observe(window())).rejects.toThrow("DUEL_LIVE_FRAME_RATE");
  h.advance(1000); const second = h.observer.observe(window());
  const rejection = expect(second).rejects.toThrow("DUEL_LIVE_CANCELLED"); h.observer.close(); await rejection;
});
test("provider close errors never leak secret URLs or upstream payload", async () => {
  const h = providerHarness(); await h.opening;
  const result = h.observer.observe(window());
  const rejection = expect(result).rejects.toThrow("DUEL_LIVE_PROVIDER_UNAVAILABLE");
  h.socket.receive({ error: { message: SECRET } }); await rejection;
});

test("decodes binary provider JSON in order before processing turn completion", async () => {
  const h = providerHarness(); await h.opening;
  const result = h.observer.observe(window());
  const call = { toolCall: { functionCalls: [{ id: "binary-call", name: "report_observation",
    args: { ...observation, windowId: "window-1", frameSeq: 0 } }] } };
  h.socket.onmessage?.({ data: new Blob([JSON.stringify(call)]) });
  h.socket.onmessage?.({ data: new TextEncoder().encode(JSON.stringify({ serverContent: { turnComplete: true } })).buffer });
  expect(await result).toEqual(observation);
  expect(h.socket.sent[2].toolResponse.functionResponses[0].id).toBe("binary-call"); h.observer.close();
});

test("provider observation timeout cancels the pending candidate and closes its session", async () => {
  const socket = new Socket();
  const observer = createDuelGeminiObserver({ apiKey: SECRET, createSocket: () => socket, observationTimeoutMs: 10 });
  const opening = observer.open(); socket.open(); socket.receive({ setupComplete: {} }); await opening;
  await expect(observer.observe(window())).rejects.toThrow("DUEL_LIVE_PROVIDER_TIMEOUT");
  expect(socket.readyState).toBe(3);
});

function gatewayHarness(options: { allowDev?: boolean; apiKey?: string; observation?: DuelLiveObservation; commitFailure?: boolean;
  gameId?: DuelGeminiWindow["gameId"] } = {}) {
  let time = NOW;
  const environment = (): DuelLiveEnvironment => ({ now: time, id: randomUUID, randomInt: () => 0 });
  let state = createDuelLiveState({ roomId: ROOM, launchId: LAUNCH, hostUserId: USER, gameId: options.gameId ?? "pawrange", players: [
    { userId: USER, dogId: randomUUID(), name: "Dog A", slot: 1 }, { userId: FRIEND, dogId: randomUUID(), name: "Dog B", slot: 2 },
  ] }, "ai", environment());
  const client = new Socket(); client.readyState = 1;
  const media = { upload: jest.fn(async (): Promise<void> => undefined), remove: jest.fn(async (): Promise<void> => undefined), sign: jest.fn(async () => "https://signed.example/image") };
  const fakeObserver = { open: jest.fn(async (): Promise<void> => undefined), observe: jest.fn(async () => options.observation ?? observation), close: jest.fn() };
  const deps: DuelLiveGatewayDependencies = {
    apiKey: options.apiKey ?? SECRET, allowDev: options.allowDev ?? false, now: () => time,
    authenticate: jest.fn(async token => token === "user-token" ? { id: USER } : token === "friend-token" ? { id: FRIEND } : null),
    store: {
      load: jest.fn(async (_roomId, actorId) => { if (![USER, FRIEND].includes(actorId)) throw Error("DUEL_LIVE_NOT_MEMBER"); return state; }),
      update: jest.fn(async (_roomId, _actorId, expected, next) => {
        if (expected !== state.revision) throw Error("DUEL_LIVE_STALE");
        if (options.commitFailure && next.records.length) { state = next; throw Error("ambiguous transport failure"); }
        state = next; return state;
      }),
    }, media,
    crypto: webcrypto as unknown as DuelLiveGatewayDependencies["crypto"],
    createProviderSocket: () => { throw Error("real provider forbidden in tests"); },
    createObserver: () => fakeObserver as DuelGeminiObserver,
    upgrade: () => ({ socket: client, response: new Response(null) }), keepAlive: () => undefined,
  };
  const handler = createDuelLiveGateway(deps);
  const request = (body: unknown, token = "user-token") => handler(new Request("https://local.test/duel-live", {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
  const connect = async () => {
    await handler(new Request("https://local.test/duel-live", { headers: { Upgrade: "websocket" } }));
    client.receive({ type: "auth", accessToken: "user-token", roomId: ROOM, turnId: state.turnId });
    await spin(() => client.sent.some(message => message.type === "ready"));
    return client.sent.find(message => message.type === "ready").epoch as string;
  };
  return { handler, request, connect, client, deps, media, fakeObserver, get state() { return state; }, advance(ms: number) { time += ms; } };
}
test("HTTP rejects unauthenticated users and forged AI commands; dev requires server opt-in", async () => {
  const h = gatewayHarness();
  expect((await h.request({ roomId: ROOM, command: { action: "get" } }, "bad-token")).status).toBe(401);
  expect((await h.request({ roomId: ROOM, command: { action: "ai_observation", observation } })).status).toBe(422);
  expect((await h.request({ roomId: ROOM, command: { action: "toString" } })).status).toBe(422);
  expect((await h.request({ roomId: ROOM, mode: "dev", command: { action: "get" } })).status).toBe(403);
  expect((await h.request({ roomId: ROOM, turnId: h.state.turnId, command: { action: "dev_observation", observation } })).status).toBe(403);
  expect(h.fakeObserver.open).not.toHaveBeenCalled();
});
test("HTTP returns a redacted snapshot and rejects stale mutation targets", async () => {
  const h = gatewayHarness();
  const response = await h.request({ roomId: ROOM, command: { action: "get" } });
  const body = await response.json(); expect(body.snapshot.internal).toBeUndefined();
  expect(body.snapshot).toMatchObject({ roomId: ROOM, gameId: "pawrange", mode: "ai" });
  expect((await h.request({ roomId: ROOM, turnId: randomUUID(), command: { action: "verify", requestId: "verify-1234" } })).status).toBe(409);
});

test.each(["one-more", "just-right"] as const)("%s countdown starts after slow Gemini setup, not during warmup", async gameId => {
  const h = gatewayHarness({ gameId }), turnId = h.state.turnId;
  await h.request({ roomId: ROOM, turnId, command: { action: "prepare", ...(gameId === "one-more" ? { choice: "sit" } : {}) } });
  await h.request({ roomId: ROOM, turnId, command: { action: "prepare", ...(gameId === "one-more" ? { choice: "stand" } : {}) } }, "friend-token");
  expect(h.state.phase).toBe("preparing"); expect(h.state.startsAt).toBeNull();
  let finishSetup!: () => void;
  h.fakeObserver.open.mockImplementationOnce(() => new Promise<void>(resolve => { finishSetup = resolve; }));
  const connecting = h.connect(); await spin(() => h.fakeObserver.open.mock.calls.length === 1);
  h.advance(8000);
  expect(h.state.internal.epoch).toBeNull(); expect(h.state.startsAt).toBeNull();
  finishSetup(); const epoch = await connecting;
  expect(h.state.internal.epoch).toBe(epoch); expect(h.state.phase).toBe("countdown");
  expect(h.state.startsAt).toBe(NOW + 8000 + 3000);
  expect(h.client.sent.find(message => message.type === "ready").serverNowMs).toBe(NOW + 8000);
  h.client.close();
});

test("a turn change during Gemini warmup closes the provider without claiming a stale epoch", async () => {
  const h = gatewayHarness(), oldTurn = h.state.turnId;
  let finishSetup!: () => void;
  h.fakeObserver.open.mockImplementationOnce(() => new Promise<void>(resolve => { finishSetup = resolve; }));
  await h.handler(new Request("https://local.test/duel-live", { headers: { Upgrade: "websocket" } }));
  h.client.receive({ type: "auth", accessToken: "user-token", roomId: ROOM, turnId: oldTurn });
  await spin(() => h.fakeObserver.open.mock.calls.length === 1);
  expect((await h.request({ roomId: ROOM, turnId: oldTurn, command: { action: "skip" } })).status).toBe(200);
  finishSetup(); await spin(() => h.client.readyState === 3);
  expect(h.fakeObserver.close).toHaveBeenCalled(); expect(h.state.internal.epoch).toBeNull();
  expect(h.client.sent.some(message => message.type === "ready")).toBe(false);
});
test("Pawrange requires explicit Verify before a frame can reach Gemini", async () => {
  const h = gatewayHarness(); const epoch = await h.connect();
  h.client.receive({ type: "frame", epoch, frame: image(), verificationId: "not-verified" });
  await spin(() => h.client.sent.some(message => message.code === "DUEL_LIVE_VERIFY_REQUIRED"));
  expect(h.fakeObserver.observe).not.toHaveBeenCalled(); expect(h.media.upload).not.toHaveBeenCalled(); h.client.close();
});
test("Verify saves representative evidence and changes turn once; duplicate request is read-only", async () => {
  const h = gatewayHarness(); const epoch = await h.connect(), oldTurn = h.state.turnId;
  const body = { roomId: ROOM, turnId: oldTurn, command: { action: "verify", requestId: "verify-1234" } };
  expect((await h.request(body)).status).toBe(200);
  h.client.receive({ type: "frame", epoch, frame: image(), verificationId: "verify-1234" });
  await spin(() => h.client.sent.some(message => message.type === "snapshot"));
  expect(h.state.records).toHaveLength(1); expect(h.state.activeUserId).toBe(FRIEND);
  expect(h.media.upload).toHaveBeenCalledTimes(1);
  expect(h.state.records[0].imagePath).toMatch(new RegExp(`^${ROOM}/`));
  expect(h.state.records[0].evidence).toMatchObject({ capturedAtMs: NOW, uncertaintyMs: 20,
    model: "gemini-3.8-live", promptVersion: "duel-live-observer-v1", limitations: ["Coarse estimate"] });
  expect((await h.request(body)).status).toBe(200); expect(h.state.records).toHaveLength(1);
  const signed = await h.request({ roomId: ROOM, mediaRecordId: h.state.records[0].id }, "friend-token");
  expect(await signed.json()).toEqual({ url: "https://signed.example/image", expiresAt: NOW + 60_000 });
  h.client.close();
});
test("unknown absolute size is inconclusive, never an invented size/zero record", async () => {
  const h = gatewayHarness({ observation: { ...observation, sizeLower: null, sizeUpper: null, sizeBasis: null } });
  const epoch = await h.connect();
  await h.request({ roomId: ROOM, turnId: h.state.turnId, command: { action: "verify", requestId: "verify-1234" } });
  h.client.receive({ type: "frame", epoch, frame: image(), verificationId: "verify-1234" });
  await spin(() => h.client.sent.some(message => message.type === "snapshot"));
  expect(h.state.phase).toBe("inconclusive"); expect(h.state.records).toHaveLength(0);
  expect(h.media.upload).not.toHaveBeenCalled(); h.client.close();
});

test.each(["inconclusive", "interrupted"])("Pawrange can reconnect from %s before a new Verify", async phase => {
  const h = gatewayHarness({ observation: { ...observation, sizeLower: null, sizeUpper: null, sizeBasis: null } });
  const firstEpoch = await h.connect(), oldTurn = h.state.turnId;
  await h.request({ roomId: ROOM, turnId: oldTurn, command: { action: "verify", requestId: "verify-1234" } });
  if (phase === "inconclusive") {
    h.client.receive({ type: "frame", epoch: firstEpoch, frame: image(), verificationId: "verify-1234" });
    await spin(() => h.state.phase === "inconclusive");
  } else await h.request({ roomId: ROOM, turnId: oldTurn, command: { action: "interrupt" } });
  h.client.close(); h.client.readyState = 1; h.client.sent = [];
  const secondEpoch = await h.connect();
  expect(secondEpoch).not.toBe(firstEpoch); expect(h.state.phase).toBe(phase); expect(h.state.turnId).toBe(oldTurn);
  expect((await h.request({ roomId: ROOM, turnId: oldTurn, command: { action: "verify", requestId: "verify-5678" } })).status).toBe(200);
  expect(h.state.phase).toBe("verifying"); expect(h.state.records).toHaveLength(0); h.client.close();
});

test.each([
  ["one-more", "inconclusive"], ["one-more", "interrupted"],
  ["just-right", "inconclusive"], ["just-right", "interrupted"],
] as const)("%s can reconnect from %s before explicit Retry", async (gameId, phase) => {
  const h = gatewayHarness({ gameId }); const firstEpoch = await h.connect(), oldTurn = h.state.turnId;
  await h.request({ roomId: ROOM, turnId: oldTurn, command: { action: "prepare", ...(gameId === "one-more" ? { choice: "sit" } : {}) } });
  await h.request({ roomId: ROOM, turnId: oldTurn, command: { action: "prepare", ...(gameId === "one-more" ? { choice: "stand" } : {}) } }, "friend-token");
  if (phase === "interrupted") await h.request({ roomId: ROOM, turnId: oldTurn, command: { action: "interrupt" } });
  else { h.advance(40_000); await h.request({ roomId: ROOM, command: { action: "get" } }); }
  expect(h.state.phase).toBe(phase);
  const progress = { ...h.state.progress };
  h.client.close(); h.client.readyState = 1; h.client.sent = [];
  const secondEpoch = await h.connect();
  expect(secondEpoch).not.toBe(firstEpoch); expect(h.state.phase).toBe(phase); expect(h.state.turnId).toBe(oldTurn);
  expect(h.state.progress).toEqual(progress); expect(h.state.records).toHaveLength(0);
  expect((await h.request({ roomId: ROOM, turnId: oldTurn, command: { action: "retry" } })).status).toBe(200);
  expect(h.state.turnId).not.toBe(oldTurn); h.client.close();
});
test("does not delete referenced media after an ambiguous commit transport error", async () => {
  const h = gatewayHarness({ commitFailure: true }); const epoch = await h.connect();
  await h.request({ roomId: ROOM, turnId: h.state.turnId, command: { action: "verify", requestId: "verify-1234" } });
  h.client.receive({ type: "frame", epoch, frame: image(), verificationId: "verify-1234" });
  await spin(() => h.client.sent.some(message => message.code === "DUEL_LIVE_INTERNAL"));
  expect(h.state.records).toHaveLength(1); expect(h.media.remove).not.toHaveBeenCalled(); h.client.close();
});

test("disconnect while evidence is uploading discards the candidate without advancing the turn", async () => {
  const h = gatewayHarness(); const epoch = await h.connect(), oldTurn = h.state.turnId;
  let finishUpload!: () => void;
  h.media.upload.mockImplementationOnce(() => new Promise<void>(resolve => { finishUpload = resolve; }));
  await h.request({ roomId: ROOM, turnId: oldTurn, command: { action: "verify", requestId: "verify-1234" } });
  h.client.receive({ type: "frame", epoch, frame: image(), verificationId: "verify-1234" });
  await spin(() => h.media.upload.mock.calls.length === 1);
  h.client.close(); finishUpload(); await spin(() => h.media.remove.mock.calls.length === 1);
  expect(h.state.records).toHaveLength(0); expect(h.state.turnId).toBe(oldTurn);
});

test("nonparticipants cannot get private images and arbitrary record ids are not signed", async () => {
  const h = gatewayHarness();
  expect((await h.request({ roomId: ROOM, mediaRecordId: randomUUID() }, "bad-token")).status).toBe(401);
  expect((await h.request({ roomId: ROOM, mediaRecordId: randomUUID() }, "friend-token")).status).toBe(422);
  expect(h.media.sign).not.toHaveBeenCalled();
});
test("invalid socket authentication never opens a Gemini connection", async () => {
  const h = gatewayHarness();
  await h.handler(new Request("https://local.test/duel-live", { headers: { Upgrade: "websocket" } }));
  h.client.receive({ type: "auth", accessToken: "bad-token", roomId: ROOM, turnId: h.state.turnId });
  await spin(() => h.client.readyState === 3);
  expect(h.fakeObserver.open).not.toHaveBeenCalled(); expect(JSON.stringify(h.client.sent)).not.toContain(SECRET);
});
