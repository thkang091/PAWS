import * as FileSystem from "expo-file-system/legacy";
import { env } from "@/config/env";
import { getSupabaseClient } from "@/lib/supabase";
import { parseSoloVideoContext, type SoloVideoContext } from "../../dog-perception/video";
import { acceptSoloVideoResponse, canonicalVideoValue, type SoloVideoVerification } from "../../dog-perception/videoReceipt";
import type { SoloRecording } from "./soloRecording";
import { isCompleteSoloRound } from "./soloRoundCompletion";

export type { SoloVideoVerification } from "../../dog-perception/videoReceipt";
export type SoloVideoTargetReference = NonNullable<SoloVideoContext["targetReference"]>;
export type SoloVideoProgress = "preparing" | "uploading" | "checking";
export const SOLO_VIDEO_MAX_BYTES = 12 * 1024 * 1024;
export const SOLO_VIDEO_CLIENT_TIMEOUT_MS = 140_000;
type Owner = { userId: string; dogId: string };
type Input = {
  recording: SoloRecording; owner: Owner; videoDurationMs: number;
  targetReference?: SoloVideoTargetReference;
  onProgress?: (stage: SoloVideoProgress) => void;
  isCurrent?: () => boolean;
};
type Upload = { uploadAsync(): Promise<{ status: number; body: string } | null | undefined>; cancelAsync(): Promise<unknown> };
export type SoloVideoFileInput = {
  context: SoloVideoContext; userId: string; uri: string;
  /** The round was entered with silver, so the server settles the fee and the gold with the result. */
  entry?: "silver";
  onProgress?: (stage: SoloVideoProgress) => void;
  isCurrent?: () => boolean;
};
export type SoloVideoClientDependencies = {
  endpoint: string; publicKey: string; cacheDirectory: string | null;
  session(): Promise<{ userId: string; accessToken: string } | null>;
  fileInfo(uri: string): Promise<{ exists: boolean; isDirectory?: boolean; size?: number; modificationTime?: number }>;
  upload(uri: string, token: string, context: SoloVideoContext, progress: () => void, entry?: "silver"): Upload;
  timeoutMs?: number;
};
export type SoloVideoFileDependencies = Pick<SoloVideoClientDependencies, "session" | "fileInfo" | "upload" | "timeoutMs"> & {
  /** Enforce the caller's source policy before any authentication or upload.
   * A development asset must be pinned independently; it is not a camera recording. */
  validateFile(input: Pick<SoloVideoFileInput, "uri" | "context" | "userId">): void | Promise<void>;
};

export class SoloVideoCancelledError extends Error {
  constructor() { super("The dog, account or recording changed. Start the check again."); this.name = "SoloVideoCancelledError"; }
}

export function createSoloVideoContext(input: Pick<Input, "recording" | "owner" | "videoDurationMs" | "targetReference">): SoloVideoContext {
  const { recording, owner, videoDurationMs } = input;
  const timing = recording.gameId === "longest-sit" ? recording.hold : recording.solo;
  if (!timing || timing.captureSource !== "expo-camera-paws-v1" || recording.durationSeconds !== 20 ||
    timing.userId !== owner.userId || timing.dogId !== owner.dogId || !isCompleteSoloRound(timing, videoDurationMs) ||
    (recording.gameId === "longest-sit" ? !!recording.solo : !!recording.hold)) {
    throw new Error("A complete round for the current dog is required before checking.");
  }
  const context = parseSoloVideoContext({ version: 1, recordingId: recording.id, dogId: owner.dogId,
    recordedAt: timing.recordedAt, configuration: recording.gameId === "longest-sit"
      ? { gameId: "longest-sit", stance: recording.hold!.stance } : recording.solo!.config,
    cueVideoMs: timing.cueVideoMs, cueUncertaintyMs: timing.cueUncertaintyMs, videoDurationMs,
    ...(input.targetReference ? { targetReference: input.targetReference } : {}) });
  if (recording.gameId !== context.configuration.gameId) {
    throw new Error("The recording's game does not match its verification settings.");
  }
  return context;
}

function assertLocalCameraFile(uri: string, cacheDirectory: string | null): void {
  try {
    if (!cacheDirectory || /%(?:2f|5c)/i.test(uri) || /\\/.test(decodeURIComponent(uri)) ||
      /(?:^|\/)\.{1,2}(?:\/|$)/.test(decodeURIComponent(uri))) throw new Error();
    const file = new URL(uri), camera = new URL("Camera/", cacheDirectory);
    const path = decodeURIComponent(file.pathname), directory = decodeURIComponent(camera.pathname);
    if (file.protocol !== "file:" || file.host !== camera.host || file.search || file.hash || !path.startsWith(directory) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}\.(mp4|mov)$/i.test(path.slice(directory.length))) throw new Error();
  } catch { throw new Error("Only this round’s camera video can be sent for checking."); }
}

function responseError(status: number): string {
  if (status === 401) return "Your session expired. Sign in again before checking the video.";
  if (status === 403) return "This recording does not belong to the selected dog and account.";
  if (status === 413) return "This video is too large to check. Retake the round in the updated app.";
  if (status === 429 || status === 409) return "A video check is already running or the service is busy. Wait a moment before trying again.";
  if (status === 400 || status === 422) return "The video or round timing could not be checked. Retake the complete round.";
  if (status === 504) return "The video check took too long. Your recording is still here; try again when connected.";
  if (status === 503) return "Video checking is temporarily unavailable. Your recording is still here.";
  return "The video could not be checked. Check your connection and try again.";
}

/** Authenticated transport shared by independently guarded video sources.
 * The caller retains its file-read lease until this promise settles. */
export function createSoloVideoFileVerifier(deps: SoloVideoFileDependencies) {
  const pending = new Map<string, Promise<SoloVideoVerification>>();
  const completed = new Map<string, SoloVideoVerification>();
  return async (input: SoloVideoFileInput): Promise<SoloVideoVerification> => {
    const current = () => { if (input.isCurrent && !input.isCurrent()) throw new SoloVideoCancelledError(); };
    current();
    const context = parseSoloVideoContext(input.context);
    const ownerId = input.userId, uri = input.uri, entry = input.entry;
    await deps.validateFile({ uri, context, userId: ownerId });
    current();
    input.onProgress?.("preparing");
    const session = await deps.session();
    current();
    if (!session?.accessToken || session.userId !== ownerId) throw new Error("Sign in to the account that recorded this round.");
    const info = await deps.fileInfo(uri);
    current();
    if (!info.exists || info.isDirectory || typeof info.size !== "number" || !Number.isFinite(info.size) || info.size <= 0) {
      throw new Error("The recorded video is missing or empty. Retake the round.");
    }
    if (info.size > SOLO_VIDEO_MAX_BYTES) throw new Error(responseError(413));
    const key = canonicalVideoValue({ ownerId, context, entry, uri, size: info.size, modified: info.modificationTime });
    const previous = completed.get(key);
    if (previous) return previous;
    const running = pending.get(key);
    if (running) { const value = await running; current(); return value; }
    const task = (async () => {
      current();
      input.onProgress?.("uploading");
      const upload = deps.upload(uri, session.accessToken, context, () => {
        if (!input.isCurrent || input.isCurrent()) input.onProgress?.("checking");
      }, entry);
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let cancellation: ReturnType<typeof setInterval> | undefined;
      let stopping = false;
      let cancelCompletion: Promise<unknown> | undefined;
      const interrupted = new Promise<never>((_, reject) => {
        const stop = (error: Error) => {
          if (stopping) return;
          stopping = true;
          clearTimeout(timeout); clearInterval(cancellation);
          // Keep the caller's file-read lease while awaiting cancellation acknowledgment.
          cancelCompletion = Promise.resolve().then(() => upload.cancelAsync());
          void cancelCompletion.then(() => reject(error), () => reject(error));
        };
        timeout = setTimeout(() => stop(new Error(responseError(504))), deps.timeoutMs ?? SOLO_VIDEO_CLIENT_TIMEOUT_MS);
        if (input.isCurrent) cancellation = setInterval(() => {
          if (input.isCurrent!()) return;
          stop(new SoloVideoCancelledError());
        }, 250);
      });
      try {
        const response = await Promise.race([upload.uploadAsync(), interrupted]);
        current();
        if (!response) throw new Error("The upload was interrupted. Your recording is still here.");
        if (response.status !== 200) throw new Error(responseError(response.status));
        if (response.body.length > 1_000_000) throw new Error("The video response was too large to validate.");
        let raw: unknown;
        try { raw = JSON.parse(response.body); } catch { throw new Error("The video service returned an unreadable response. No score was saved."); }
        const receipt = acceptSoloVideoResponse(raw, { userId: ownerId, context });
        current();
        completed.set(key, receipt);
        while (completed.size > 12) completed.delete(completed.keys().next().value!);
        return receipt;
      } finally {
        clearTimeout(timeout);
        clearInterval(cancellation);
        // uploadAsync can reject before cancelAsync acknowledges cancellation.
        // Await that acknowledgment; it does not prove native reader closure.
        if (cancelCompletion) await cancelCompletion.catch(() => undefined);
      }
    })();
    pending.set(key, task);
    try { return await task; }
    finally { if (pending.get(key) === task) pending.delete(key); }
  };
}

/** Camera rounds retain their complete-round, owner, capture-source and URI guards. */
export function createSoloVideoVerifier(deps: SoloVideoClientDependencies) {
  const verifyFile = createSoloVideoFileVerifier({ ...deps,
    validateFile: ({ uri }) => assertLocalCameraFile(uri, deps.cacheDirectory),
  });
  return async (input: Input): Promise<SoloVideoVerification> => {
    if (input.isCurrent && !input.isCurrent()) throw new SoloVideoCancelledError();
    const context = createSoloVideoContext(input);
    return verifyFile({ context, userId: input.owner.userId, uri: input.recording.uri, entry: input.recording.entry,
      onProgress: input.onProgress, isCurrent: input.isCurrent });
  };
}

let verifier: ReturnType<typeof createSoloVideoVerifier> | null = null;
export async function verifySoloRecording(input: Input): Promise<SoloVideoVerification> {
  if (!env.isValid || !getSupabaseClient()) throw new Error("Sign in and connect to the internet to check this round.");
  if (!verifier) {
    const endpoint = `${env.data.supabaseUrl}/functions/v1/verify-solo-video`;
    const publicKey = env.data.supabaseAnonKey;
    verifier = createSoloVideoVerifier({ endpoint, publicKey, cacheDirectory: FileSystem.cacheDirectory,
      async session() {
        const { data, error } = await getSupabaseClient()!.auth.getSession();
        return !error && data.session ? { userId: data.session.user.id, accessToken: data.session.access_token } : null;
      },
      fileInfo: uri => FileSystem.getInfoAsync(uri),
      upload: (uri, accessToken, context, progress, entry) => FileSystem.createUploadTask(endpoint, uri, {
        httpMethod: "POST", uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        sessionType: FileSystem.FileSystemSessionType.FOREGROUND, fieldName: "video",
        mimeType: uri.toLowerCase().endsWith(".mov") ? "video/quicktime" : "video/mp4",
        parameters: { context: JSON.stringify(context) }, headers: { Authorization: `Bearer ${accessToken}`, apikey: publicKey,
          ...(entry ? { "x-solo-entry": entry } : {}) },
      }, data => { if (data.totalBytesExpectedToSend > 0 && data.totalBytesSent >= data.totalBytesExpectedToSend) progress(); }),
    });
  }
  return verifier(input);
}
