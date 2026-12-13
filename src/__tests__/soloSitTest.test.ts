jest.mock("react-native", () => ({ Platform: { OS: "ios" } }));
jest.mock("react-native/Libraries/Core/Devtools/getDevServer", () => ({ __esModule: true,
  default: () => ({ bundleLoadedFromServer: true, fullBundleUrl: "https://paws.exp.direct/entry.bundle", url: "https://paws.exp.direct/" }) }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "file:///cache/", getInfoAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(), deleteAsync: jest.fn(), moveAsync: jest.fn(), createDownloadResumable: jest.fn(),
  createUploadTask: jest.fn(), FileSystemSessionType: { FOREGROUND: 0 }, FileSystemUploadType: { MULTIPART: 1 } }));
jest.mock("@/config/env", () => ({ env: { isValid: true, data: { supabaseUrl: "https://test.invalid", supabaseAnonKey: "public" } } }));
jest.mock("@/lib/supabase", () => ({ getSupabaseClient: jest.fn(() => ({})) }));
jest.mock("../features/game/flow/soloVideoVerification", () => ({
  SoloVideoCancelledError: class extends Error {},
  createSoloVideoFileVerifier: jest.fn(),
}));

function harness() {
  jest.resetModules();
  (globalThis as any).__DEV__ = true;
  const files = require("expo-file-system/legacy");
  const transport = require("../features/game/flow/soloVideoVerification");
  const module = require("../features/game/flow/soloSitTest") as typeof import("../features/game/flow/soloSitTest");
  files.getInfoAsync.mockResolvedValue({ exists: true, isDirectory: false, size: module.SOLO_SIT_TEST.bytes, md5: module.SOLO_SIT_TEST.md5 });
  const verify = jest.fn(async input => ({ videoSha256: module.SOLO_SIT_TEST.sha256 as string, context: input.context }));
  transport.createSoloVideoFileVerifier.mockReturnValue(verify);
  return { module, files, transport, verify };
}

test("release mode refuses fixture loading and submission before file or auth work", async () => {
  const h = harness(); (globalThis as any).__DEV__ = false;
  await expect(h.module.getSoloSitTestVideo()).rejects.toThrow("only in development");
  await expect(h.module.verifySoloSitTest({ owner: { userId: "u", dogId: "d" } })).rejects.toThrow("only in development");
  expect(h.files.getInfoAsync).not.toHaveBeenCalled();
  expect(h.transport.createSoloVideoFileVerifier).not.toHaveBeenCalled();
});

test.each(["https://user:pass@paws.exp.direct", "http://paws.exp.direct", "https://untrusted.example", "file:///private/clip.mp4"])(
  "refuses unsafe or unrelated fixture host %s", host => {
    expect(() => harness().module.soloSitTestAssetUrl(host)).toThrow();
  });

test("asset route is fixed even when a bundle URL has a different path or query", () => {
  const h = harness();
  expect(h.module.soloSitTestAssetUrl("https://paws.exp.direct/entry.bundle?url=secret")).toBe(`https://paws.exp.direct${h.module.SOLO_SIT_TEST.path}`);
  expect(h.module.soloSitTestAssetUrl("http://localhost:18942/game/sit-test")).toBe(`http://localhost:18942${h.module.SOLO_SIT_TEST.path}`);
});

test.each([{}, { exists: true, size: 1792998, md5: "incorrect" }, { exists: true, size: 1, md5: "316f1a7c555d8632d62351fb09fb97f4" },
  { exists: true, size: 1792998, isDirectory: true, md5: "316f1a7c555d8632d62351fb09fb97f4" }])("rejects a changed or missing cached fixture", info => {
  expect(harness().module.isSoloSitTestFile(info as any)).toBe(false);
});

test("loads the pinned fixture in its own cache without forging a camera recording", async () => {
  const h = harness();
  const video = await h.module.getSoloSitTestVideo();
  expect(video.uri).toContain("/SoloTestFixtures/"); expect(video.uri).not.toContain("/Camera/");
  expect(video.durationMs).toBe(20000); expect(h.files.createDownloadResumable).not.toHaveBeenCalled();
  await h.module.verifySoloSitTest({ owner: { userId: "u", dogId: "d" } });
  const input = h.verify.mock.calls[0][0];
  expect(input.userId).toBe("u"); expect(input.context.dogId).toBe("d");
  expect(input.context.recordingId).toMatch(/^dev-sit-montage-/);
  expect(input.context.configuration).toEqual({ gameId: "longest-sit", stance: "sit" });
  expect(input).not.toHaveProperty("recording"); expect(input.context).not.toHaveProperty("captureSource");
});

test("source policy rechecks file integrity and rejects unrelated settings", async () => {
  const h = harness(); await h.module.verifySoloSitTest({ owner: { userId: "u", dogId: "d" } });
  const policy = h.transport.createSoloVideoFileVerifier.mock.calls[0][0].validateFile;
  const input = h.verify.mock.calls[0][0];
  await expect(policy(input)).resolves.toBeUndefined();
  await expect(policy({ ...input, uri: "file:///cache/other.mp4" })).rejects.toThrow("prepared");
  await expect(policy({ ...input, context: { ...input.context, configuration: { gameId: "longest-sit", stance: "down" } } })).rejects.toThrow("prepared");
  h.files.getInfoAsync.mockResolvedValue({ exists: true, size: 1792998, md5: "changed" });
  await expect(policy(input)).rejects.toThrow("changed");
});

test("a different video hash from the real server is rejected", async () => {
  const h = harness(); h.verify.mockResolvedValue({ videoSha256: "wrong", context: {} });
  await expect(h.module.verifySoloSitTest({ owner: { userId: "u", dogId: "d" } })).rejects.toThrow("different video");
});

test("an obsolete screen cannot submit; explicit new checks use distinct contexts", async () => {
  const h = harness();
  await expect(h.module.verifySoloSitTest({ owner: { userId: "u", dogId: "d" }, isCurrent: () => false })).rejects.toThrow();
  expect(h.verify).not.toHaveBeenCalled();
  await h.module.verifySoloSitTest({ owner: { userId: "u", dogId: "d" } });
  await h.module.verifySoloSitTest({ owner: { userId: "u", dogId: "d" } });
  expect(h.verify.mock.calls[0][0].context.recordingId).not.toBe(h.verify.mock.calls[1][0].context.recordingId);
});
