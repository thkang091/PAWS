jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///app/cache/" }));
jest.mock("@/config/env", () => ({ env: { isValid: false } }));
jest.mock("@/lib/supabase", () => ({ getSupabaseClient: () => null }));
import { createSoloVideoFileVerifier, createSoloVideoVerifier, SOLO_VIDEO_MAX_BYTES, type SoloVideoClientDependencies } from "../features/game/flow/soloVideoVerification";
import { isAuthenticatedSoloVideoResponse, parseSoloVideoReceipt } from "../features/dog-perception/videoReceipt";
import { videoContext, videoOwner, videoRecording, videoResponse } from "./fixtures/soloVideo";

function harness() {
  const cancelAsync = jest.fn(async () => {});
  const uploadAsync = jest.fn(async () => ({ status: 200, body: JSON.stringify(videoResponse()) }));
  const dependencies: SoloVideoClientDependencies = {
    endpoint: "https://test.invalid/functions/v1/verify-solo-video", publicKey: "public-only", cacheDirectory: "file:///app/cache/",
    session: jest.fn(async () => ({ userId: videoOwner.userId, accessToken: "user-session" })),
    fileInfo: jest.fn(async () => ({ exists: true, isDirectory: false, size: 2000, modificationTime: 100 })),
    upload: jest.fn((_uri, _token, _context, progress) => { progress(); return { uploadAsync, cancelAsync }; }), timeoutMs: 1000,
  };
  return { deps: dependencies, uploadAsync, cancelAsync, verify: createSoloVideoVerifier(dependencies),
    input: { recording: videoRecording(), owner: { ...videoOwner }, videoDurationMs: 23500, onProgress: jest.fn() } };
}

test("sends the actual camera URI and authenticated context, reuses one in-flight check and cached receipt", async () => {
  const h = harness();
  const [a, b] = await Promise.all([h.verify(h.input), h.verify(h.input)]);
  expect(a).toBe(b); expect(a.assessment.status).toBe("verified");
  expect(isAuthenticatedSoloVideoResponse(a)).toBe(true);
  expect(Object.isFrozen(a.evidence.segments)).toBe(true);
  expect(h.deps.upload).toHaveBeenCalledTimes(1);
  expect(h.deps.upload).toHaveBeenCalledWith(h.input.recording.uri, "user-session", a.context, expect.any(Function), undefined);
  expect(await h.verify(h.input)).toBe(a); expect(h.uploadAsync).toHaveBeenCalledTimes(1);
  expect(h.input.onProgress).toHaveBeenCalledWith("uploading");
  expect(h.input.onProgress).toHaveBeenCalledWith("checking");
  expect(isAuthenticatedSoloVideoResponse(parseSoloVideoReceipt(JSON.parse(JSON.stringify(a))))).toBe(false);
});

test("an independently guarded file uses the same authenticated transport without fabricating camera metadata", async () => {
  const h = harness();
  const uri = "file:///app/cache/DevelopmentFixtures/pinned-sit.mp4";
  const validateFile = jest.fn(({ uri: candidate }: { uri: string }) => {
    if (candidate !== uri) throw new Error("Unrecognized development asset.");
  });
  const verifyFile = createSoloVideoFileVerifier({ ...h.deps, validateFile });
  const input = { context: videoContext(), userId: videoOwner.userId, uri };
  const [a, b] = await Promise.all([verifyFile(input), verifyFile(input)]);
  expect(a).toBe(b);
  expect(isAuthenticatedSoloVideoResponse(a)).toBe(true);
  expect(h.deps.upload).toHaveBeenCalledTimes(1);
  expect(h.deps.upload).toHaveBeenCalledWith(uri, "user-session", input.context, expect.any(Function), undefined);
  expect(await verifyFile(input)).toBe(a);
  expect(validateFile).toHaveBeenCalledTimes(3);
  expect(validateFile).toHaveBeenCalledWith({ uri, userId: videoOwner.userId, context: input.context });
  await expect(h.verify({ ...h.input, recording: { ...h.input.recording, uri } })).rejects.toThrow("camera video");
});

test("a file policy rejection blocks authentication and upload, including after a cached receipt", async () => {
  const h = harness();
  const validateFile = jest.fn(async () => {});
  const verifyFile = createSoloVideoFileVerifier({ ...h.deps, validateFile });
  const input = { context: videoContext(), userId: videoOwner.userId, uri: "file:///pinned-fixture.mp4" };
  await verifyFile(input);
  (h.deps.session as jest.Mock).mockClear();
  (h.deps.fileInfo as jest.Mock).mockClear();
  (h.deps.upload as jest.Mock).mockClear();
  validateFile.mockRejectedValue(new Error("Pinned asset no longer matches."));
  await expect(verifyFile(input)).rejects.toThrow("Pinned asset");
  expect(h.deps.session).not.toHaveBeenCalled();
  expect(h.deps.fileInfo).not.toHaveBeenCalled();
  expect(h.deps.upload).not.toHaveBeenCalled();
});

test("file verification rejects invalid context before source access and preserves account binding", async () => {
  const h = harness();
  const validateFile = jest.fn(() => {});
  const verifyFile = createSoloVideoFileVerifier({ ...h.deps, validateFile });
  const input = { context: videoContext(), userId: videoOwner.userId, uri: "file:///pinned-fixture.mp4" };
  await expect(verifyFile({ ...input, context: { ...input.context, videoDurationMs: 1000 } })).rejects.toThrow("20-second");
  expect(validateFile).not.toHaveBeenCalled();
  expect(h.deps.session).not.toHaveBeenCalled();
  await expect(verifyFile({ ...input, userId: "different-owner" })).rejects.toThrow("account");
  expect(h.deps.upload).not.toHaveBeenCalled();
});

test("changing the selected owner while a file policy runs cancels before authentication", async () => {
  const h = harness();
  let current = true;
  let completePolicy!: () => void;
  const validateFile = jest.fn(() => new Promise<void>(resolve => { completePolicy = resolve; }));
  const verifyFile = createSoloVideoFileVerifier({ ...h.deps, validateFile });
  const task = verifyFile({ context: videoContext(), userId: videoOwner.userId, uri: "file:///pinned-fixture.mp4", isCurrent: () => current });
  const rejected = expect(task).rejects.toThrow("changed");
  current = false;
  completePolicy();
  await rejected;
  expect(h.deps.session).not.toHaveBeenCalled();
  expect(h.deps.upload).not.toHaveBeenCalled();
});

test.each([401, 403, 413, 429, 503, 504])("HTTP %s produces a retry error and never a failed-action result", async status => {
  const h = harness(); h.uploadAsync.mockResolvedValue({ status, body: "{}" });
  await expect(h.verify(h.input)).rejects.toThrow(); expect(h.uploadAsync).toHaveBeenCalledTimes(1);
});

test("historical v1 receipts retain their version but cannot authorize a new check after the prompt update", async () => {
  const old = { ...videoResponse(), promptVersion: "dog-video-v1" };
  const historical = parseSoloVideoReceipt(old);
  expect(historical.promptVersion).toBe("dog-video-v1");
  expect(isAuthenticatedSoloVideoResponse(historical)).toBe(false);
  const h = harness();
  h.uploadAsync.mockResolvedValue({ status: 200, body: JSON.stringify(old) });
  await expect(h.verify(h.input)).rejects.toThrow("older check");
});

test.each(["different_account", "changed_settings", "forged_score", "malformed_timeline", "wrong_model"])("rejects %s from the response", async kind => {
  const h = harness(); const response: any = JSON.parse(JSON.stringify(videoResponse()));
  if (kind === "different_account") response.userId = "someone-else";
  if (kind === "changed_settings") response.context.configuration.stance = "down";
  if (kind === "forged_score") response.assessment = { ...response.assessment, scoreMs: 99999 };
  if (kind === "malformed_timeline") response.evidence = { ...response.evidence, segments: [] };
  if (kind === "wrong_model") response.model = "another-provider";
  h.uploadAsync.mockResolvedValue({ status: 200, body: JSON.stringify(response) });
  await expect(h.verify(h.input)).rejects.toThrow();
});

test.each(["outside_cache", "oversize", "empty", "wrong_user", "early_stop"])("rejects %s before uploading", async kind => {
  const h = harness();
  if (kind === "outside_cache") h.input.recording.uri = "file:///private/secret.mov";
  if (kind === "oversize") (h.deps.fileInfo as jest.Mock).mockResolvedValue({ exists: true, size: SOLO_VIDEO_MAX_BYTES + 1 });
  if (kind === "empty") (h.deps.fileInfo as jest.Mock).mockResolvedValue({ exists: true, size: 0 });
  if (kind === "wrong_user") (h.deps.session as jest.Mock).mockResolvedValue({ userId: "other", accessToken: "token" });
  if (kind === "early_stop") h.input.recording.hold!.capped = false;
  await expect(h.verify(h.input)).rejects.toThrow(); expect(h.deps.upload).not.toHaveBeenCalled();
});

test("rejects a recording whose game differs from its parsed configuration before any upload", async () => {
  const h = harness();
  const { stance: _stance, ...timing } = h.input.recording.hold!;
  h.input.recording = { ...h.input.recording, gameId: "spot-sprint", hold: undefined,
    solo: { ...timing, config: { gameId: "trick-combo", tricks: ["sit", "down", "stand"] } } };
  await expect(h.verify(h.input)).rejects.toThrow("does not match");
  expect(h.deps.session).not.toHaveBeenCalled();
  expect(h.deps.fileInfo).not.toHaveBeenCalled();
  expect(h.deps.upload).not.toHaveBeenCalled();
});

test("a changed owner cancels the pending network task and cannot mint a save receipt", async () => {
  jest.useFakeTimers();
  try {
    const h = harness(); let current = true;
    h.uploadAsync.mockImplementation(() => new Promise(() => {}));
    const task = h.verify({ ...h.input, isCurrent: () => current });
    const rejected = expect(task).rejects.toThrow("changed");
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    current = false; await jest.advanceTimersByTimeAsync(251);
    await rejected; expect(h.cancelAsync).toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});

test("a deadline cancels the upload without silently retrying a paid request", async () => {
  jest.useFakeTimers();
  try {
    const h = harness(); h.uploadAsync.mockImplementation(() => new Promise(() => {}));
    const task = h.verify(h.input); const rejected = expect(task).rejects.toThrow("too long");
    await jest.advanceTimersByTimeAsync(1001); await rejected;
    expect(h.cancelAsync).toHaveBeenCalledTimes(1); expect(h.uploadAsync).toHaveBeenCalledTimes(1);
  } finally { jest.useRealTimers(); }
});

test("cancellation retains the source file lease until cancellation acknowledgment even if upload rejects first", async () => {
  jest.useFakeTimers();
  try {
    const h = harness(); let rejectUpload!: (error: Error) => void; let acknowledgeCancel!: () => void;
    h.uploadAsync.mockImplementation(() => new Promise((_resolve, reject) => { rejectUpload = reject; }));
    h.cancelAsync.mockImplementation(() => { rejectUpload(new Error("native upload cancelled")); return new Promise(resolve => { acknowledgeCancel = resolve; }); });
    let settled = false;
    const task = h.verify(h.input).finally(() => { settled = true; });
    const rejected = expect(task).rejects.toThrow("native upload cancelled");
    await jest.advanceTimersByTimeAsync(1001);
    expect(h.cancelAsync).toHaveBeenCalledTimes(1); expect(settled).toBe(false);
    acknowledgeCancel(); await rejected; expect(settled).toBe(true);
  } finally { jest.useRealTimers(); }
});

test("a round entered with silver says so to the server", async () => {
  const h = harness();
  await h.verify({ ...h.input, recording: { ...h.input.recording, entry: "silver" } });
  expect(h.deps.upload).toHaveBeenCalledWith(h.input.recording.uri, "user-session", expect.anything(), expect.any(Function), "silver");
});
