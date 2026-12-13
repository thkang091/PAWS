import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";
import { env } from "@/config/env";
import { getSupabaseClient } from "@/lib/supabase";
import { parseSoloVideoContext, type SoloVideoContext } from "../../dog-perception/video";
import { createSoloVideoFileVerifier, SoloVideoCancelledError,
  type SoloVideoProgress, type SoloVideoVerification } from "./soloVideoVerification";

/** Private development fixture. This string is a Metro URL, never a bundled asset require. */
export const SOLO_SIT_TEST = Object.freeze({
  path: "/assets/.hold-validation-media/sit-montage-v1/sit-loop-20s.mp4",
  bytes: 1792998, durationMs: 20000,
  sha256: "708cefd892abba4851a4bb1175620e75be892ffca6444906cb0b5113d63e13ef",
  md5: "316f1a7c555d8632d62351fb09fb97f4",
  preparedAt: "2026-11-14T17:16:44.442Z",
});
type TestVideo = { uri: string; durationMs: number; blob?: Blob };
type Owner = { userId: string; dogId: string };
let loading: Promise<TestVideo> | null = null;
let cached: TestVideo | null = null;
let verifier: ReturnType<typeof createSoloVideoFileVerifier> | null = null;

function assertDevelopment(): void {
  if (!__DEV__) throw new Error("The edited-video test is available only in development.");
}

/** A server discovered from this running app, never a route-supplied download URL. */
export function soloSitTestAssetUrl(server: string): string {
  const parsed = new URL(server);
  const host = parsed.hostname.toLowerCase();
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(host);
  const privateIp = /^(?:10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(host);
  const tunnel = host.endsWith(".exp.direct");
  if (parsed.username || parsed.password || !["http:", "https:"].includes(parsed.protocol) ||
    !(loopback || privateIp || tunnel) || tunnel && parsed.protocol !== "https:") {
    throw new Error("Open this test from the PAWS development server.");
  }
  return new URL(SOLO_SIT_TEST.path, parsed.origin).href;
}

function currentAssetUrl(): string {
  if (Platform.OS === "web" && typeof window !== "undefined") return soloSitTestAssetUrl(window.location.origin);
  // Expo uses this same RN helper; it resolves the TurboModule source URL too.
  const server = require("react-native/Libraries/Core/Devtools/getDevServer").default() as {
    url: string; bundleLoadedFromServer: boolean; fullBundleUrl: string | null;
  };
  if (!server.bundleLoadedFromServer || !server.fullBundleUrl || !/^https?:/.test(server.fullBundleUrl)) {
    throw new Error("Reconnect to the PAWS development server to load the test clip.");
  }
  return soloSitTestAssetUrl(server.url);
}

function nativeUri(): string {
  if (!FileSystem.cacheDirectory) throw new Error("Test video storage is unavailable.");
  return `${FileSystem.cacheDirectory}SoloTestFixtures/sit-${SOLO_SIT_TEST.sha256}.mp4`;
}

export function isSoloSitTestFile(info: { exists: boolean; isDirectory?: boolean; size?: number; md5?: string }): boolean {
  return info.exists === true && !info.isDirectory && info.size === SOLO_SIT_TEST.bytes && info.md5?.toLowerCase() === SOLO_SIT_TEST.md5;
}

async function loadVideo(): Promise<TestVideo> {
  assertDevelopment();
  if (Platform.OS === "web") {
    if (!globalThis.crypto?.subtle) throw new Error("Open the web test using localhost or the HTTPS development-server link.");
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 30000);
    try {
      const response = await fetch(currentAssetUrl(), { signal: abort.signal, headers: { "ngrok-skip-browser-warning": "true" } });
      if (!response.ok) throw new Error("The test clip is unavailable. Keep the PAWS development server running.");
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== SOLO_SIT_TEST.bytes) throw new Error("The test video size does not match the prepared clip.");
      const hash = Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes)),
        value => value.toString(16).padStart(2, "0")).join("");
      if (hash !== SOLO_SIT_TEST.sha256) throw new Error("The test video does not match the prepared clip.");
      const blob = new Blob([bytes], { type: "video/mp4" });
      return { uri: URL.createObjectURL(blob), durationMs: SOLO_SIT_TEST.durationMs, blob };
    } finally { clearTimeout(timer); }
  }
  const uri = nativeUri();
  if (!isSoloSitTestFile(await FileSystem.getInfoAsync(uri, { md5: true }))) {
    const directory = uri.slice(0, uri.lastIndexOf("/") + 1);
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
    const temporary = `${directory}sit-download-${Date.now().toString(36)}.mp4`;
    const download = FileSystem.createDownloadResumable(currentAssetUrl(), temporary, {
      md5: true, sessionType: FileSystem.FileSystemSessionType.FOREGROUND,
      headers: { "ngrok-skip-browser-warning": "true" },
    });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; void download.cancelAsync().catch(() => undefined); }, 30000);
    try {
      const result = await download.downloadAsync();
      if (timedOut || result?.status !== 200 || !isSoloSitTestFile(await FileSystem.getInfoAsync(temporary, { md5: true }))) {
        throw new Error("The test clip could not be loaded intact. Keep the development server open and try again.");
      }
      await FileSystem.deleteAsync(uri, { idempotent: true });
      await FileSystem.moveAsync({ from: temporary, to: uri });
    } finally {
      clearTimeout(timer);
      await FileSystem.deleteAsync(temporary, { idempotent: true }).catch(() => undefined);
    }
  }
  return { uri, durationMs: SOLO_SIT_TEST.durationMs };
}

/** Loads only the pinned edited clip; no upload or account changes occur here. */
export async function getSoloSitTestVideo(): Promise<{ uri: string; durationMs: number }> {
  assertDevelopment();
  if (cached) return cached;
  if (!loading) loading = loadVideo().then(value => { cached = value; return value; }).finally(() => { loading = null; });
  return loading;
}

function testContext(owner: Owner): SoloVideoContext {
  // A deliberate Run check starts a fresh request; the UI prevents double submits.
  return parseSoloVideoContext({ version: 1,
    recordingId: `dev-sit-montage-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    dogId: owner.dogId, recordedAt: SOLO_SIT_TEST.preparedAt,
    configuration: { gameId: "longest-sit", stance: "sit" }, cueVideoMs: 0, cueUncertaintyMs: 0,
    videoDurationMs: SOLO_SIT_TEST.durationMs });
}

export async function verifySoloSitTest(input: {
  owner: Owner; onProgress?: (stage: SoloVideoProgress) => void; isCurrent?: () => boolean;
}): Promise<SoloVideoVerification> {
  assertDevelopment();
  const current = () => { if (input.isCurrent && !input.isCurrent()) throw new SoloVideoCancelledError(); };
  current();
  if (!env.isValid || !getSupabaseClient()) throw new Error("Sign in and choose your dog to run this test.");
  input.onProgress?.("preparing");
  const video = await getSoloSitTestVideo();
  current();
  if (!verifier) {
    const endpoint = `${env.data.supabaseUrl}/functions/v1/verify-solo-video`, publicKey = env.data.supabaseAnonKey;
    verifier = createSoloVideoFileVerifier({
      async validateFile({ uri, context }) {
        assertDevelopment();
        if (!cached || uri !== cached.uri || context.configuration.gameId !== "longest-sit" ||
          context.configuration.stance !== "sit" || context.cueVideoMs !== 0 || context.cueUncertaintyMs !== 0 ||
          context.videoDurationMs !== SOLO_SIT_TEST.durationMs || !context.recordingId.startsWith("dev-sit-montage-") ||
          context.recordedAt !== SOLO_SIT_TEST.preparedAt) throw new Error("Only the prepared Sit test clip is allowed here.");
        if (Platform.OS !== "web" && (uri !== nativeUri() || !isSoloSitTestFile(await FileSystem.getInfoAsync(uri, { md5: true })))) {
          cached = null;
          throw new Error("The cached test clip changed. Reload the clip before checking.");
        }
      },
      async session() {
        const { data, error } = await getSupabaseClient()!.auth.getSession();
        return !error && data.session ? { userId: data.session.user.id, accessToken: data.session.access_token } : null;
      },
      fileInfo: async uri => Platform.OS === "web"
        ? { exists: uri === cached?.uri, size: cached?.blob?.size } : FileSystem.getInfoAsync(uri),
      upload(uri, token, context, progress) {
        if (Platform.OS !== "web") return FileSystem.createUploadTask(endpoint, uri, {
          httpMethod: "POST", uploadType: FileSystem.FileSystemUploadType.MULTIPART,
          sessionType: FileSystem.FileSystemSessionType.FOREGROUND, fieldName: "video", mimeType: "video/mp4",
          parameters: { context: JSON.stringify(context) }, headers: { Authorization: `Bearer ${token}`, apikey: publicKey },
        }, event => { if (event.totalBytesExpectedToSend > 0 && event.totalBytesSent >= event.totalBytesExpectedToSend) progress(); });
        const xhr = new XMLHttpRequest();
        return {
          uploadAsync: () => new Promise<{ status: number; body: string }>((resolve, reject) => {
            if (!cached?.blob || cached.uri !== uri) { reject(new Error("Reload the test clip before checking.")); return; }
            xhr.open("POST", endpoint);
            xhr.setRequestHeader("Authorization", `Bearer ${token}`); xhr.setRequestHeader("apikey", publicKey);
            xhr.upload.onprogress = event => { if (event.lengthComputable && event.loaded >= event.total) progress(); };
            xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText });
            xhr.onerror = () => reject(new Error("Could not reach the video service. Check your connection."));
            xhr.onabort = () => reject(new SoloVideoCancelledError());
            const body = new FormData(); body.append("context", JSON.stringify(context));
            body.append("video", cached.blob, "sit-loop-20s.mp4"); xhr.send(body);
          }),
          cancelAsync: async () => { xhr.abort(); },
        };
      },
    });
  }
  const receipt = await verifier({ context: testContext(input.owner), userId: input.owner.userId, uri: video.uri,
    onProgress: input.onProgress, isCurrent: input.isCurrent });
  current();
  if (receipt.videoSha256 !== SOLO_SIT_TEST.sha256) throw new Error("The server checked a different video. No test result was accepted.");
  return receipt;
}
