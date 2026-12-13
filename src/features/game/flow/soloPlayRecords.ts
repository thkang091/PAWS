import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import type { SoloRecording } from "./soloRecording";
import { isCompleteSoloRound } from "./soloRoundCompletion";
import { isSoloGameConfig, type SoloGameConfig, type SoloVerifiedGameId } from "./soloGameVerification";
import { canonicalVideoValue, isAuthenticatedSoloVideoResponse, parseSoloVideoReceipt,
  type SoloVideoVerification } from "../../dog-perception/videoReceipt";

export type SoloPlayOwner = Readonly<{ userId: string; dogId: string }>;
export type SoloPlayGameId = "longest-sit" | SoloVerifiedGameId;
export type SoloPlayConfiguration = Readonly<{ gameId: "longest-sit"; stance: "sit" | "down" }> | Readonly<SoloGameConfig>;
export type SoloPlayRecord = Readonly<SoloPlayOwner & {
  id: string;
  gameId: SoloPlayGameId;
  recordedAt: string;
  savedAt: string;
  videoUri: string;
  videoDurationMs: number;
  roundDurationMs: 20000;
  verificationStatus: "unverified" | "verified" | "unclear" | "not_performed";
  scoreMs: number | null;
  verification?: SoloVideoVerification;
  localOnly: true;
  configuration: SoloPlayConfiguration;
  cueVideoMs: number;
  cueUncertaintyMs: number;
}>;

type Storage = Pick<typeof AsyncStorage, "getItem" | "setItem">;
export type SoloPlayFiles = {
  cacheDirectory: string | null;
  documentDirectory: string | null;
  getInfoAsync: (uri: string) => Promise<{ exists: boolean; isDirectory?: boolean; size?: number }>;
  makeDirectoryAsync: (uri: string, options: { intermediates: boolean }) => Promise<void>;
  copyAsync: (options: { from: string; to: string }) => Promise<void>;
  deleteAsync: (uri: string, options: { idempotent: boolean }) => Promise<void>;
};
type RecordMetadata = Omit<SoloPlayRecord, "videoUri">;
// Relative names survive an iOS app-container path change; no route or owner ID becomes a file path.
type Entry = { record: RecordMetadata; fileName: string; sourceName: string };
type Capture = Omit<RecordMetadata, "savedAt"> & { sourceUri: string; sourceName: string };

export class SoloPlaySaveCancelledError extends Error {
  constructor() { super("The profile or screen changed before the play could be saved."); this.name = "SoloPlaySaveCancelledError"; }
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const validId = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= 200;
const validDate = (v: unknown): v is string => typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const isGame = (v: unknown): v is SoloPlayGameId => ["longest-sit", "trick-combo", "spot-sprint", "red-light-green-light"].includes(String(v));
const cameraName = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}\.(mov|mp4)$/i;
const savedName = /^play-[a-z0-9-]+\.(mov|mp4)$/;
let fileSequence = 0;
const queues = new WeakMap<Storage, Map<string, Promise<unknown>>>();

function storageKey(owner: SoloPlayOwner): string {
  if (!owner || !validId(owner.userId) || !validId(owner.dogId)) throw new Error("A signed-in user and dog are required to save a play.");
  return `paws:solo-play:v1:${encodeURIComponent(owner.userId)}:${encodeURIComponent(owner.dogId)}`;
}
function checkCurrent(isCurrent?: () => boolean): void {
  if (isCurrent && !isCurrent()) throw new SoloPlaySaveCancelledError();
}
function directory(root: string | null, child: string): URL {
  if (!root) throw new Error("Local video storage is unavailable on this device.");
  const url = new URL(root);
  if (url.protocol !== "file:" || url.search || url.hash || !url.pathname.endsWith("/")) throw new Error("Local video storage is unavailable on this device.");
  return new URL(child, url);
}
function sourceFile(uri: unknown, files: SoloPlayFiles): { sourceUri: string; sourceName: string } {
  if (typeof uri !== "string") throw new Error("Only this app's camera recordings can be saved.");
  try {
    // Check before URL normalization, including encoded traversal and separators.
    const decoded = decodeURIComponent(uri);
    if (/%(?:2f|5c)/i.test(uri) || /\\/.test(decoded) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(decoded)) throw new Error();
    const video = new URL(uri), camera = directory(files.cacheDirectory, "Camera/");
    const pathname = decodeURIComponent(video.pathname), base = decodeURIComponent(camera.pathname);
    const sourceName = pathname.slice(base.length);
    if (video.protocol !== "file:" || video.host !== camera.host || video.search || video.hash ||
      !pathname.startsWith(base) || !cameraName.test(sourceName)) throw new Error();
    return { sourceUri: uri, sourceName };
  } catch { throw new Error("Only this app's camera recordings can be saved."); }
}
function snapshotConfiguration(value: unknown): SoloPlayConfiguration | null {
  if (object(value) && value.gameId === "longest-sit" && (value.stance === "sit" || value.stance === "down")) {
    return Object.freeze({ gameId: "longest-sit", stance: value.stance });
  }
  if (!isSoloGameConfig(value)) return null;
  return Object.freeze({ gameId: value.gameId,
    ...(value.tricks ? { tricks: Object.freeze([...value.tricks]) } : {}),
    ...(value.targetPolygon ? { targetPolygon: Object.freeze(value.targetPolygon.map(p => Object.freeze({ x: p.x, y: p.y }))) } : {}),
    ...(value.targetFrameSize ? { targetFrameSize: Object.freeze({ width: value.targetFrameSize.width, height: value.targetFrameSize.height }) } : {}),
  });
}
function verificationMatches(verification: SoloVideoVerification, metadata: Pick<RecordMetadata,
  "id" | "userId" | "dogId" | "recordedAt" | "configuration" | "cueVideoMs" | "cueUncertaintyMs" | "videoDurationMs">): boolean {
  const context = verification.context;
  return verification.userId === metadata.userId && verification.dogId === metadata.dogId &&
    verification.recordingId === metadata.id && context.recordedAt === metadata.recordedAt &&
    context.cueVideoMs === metadata.cueVideoMs && context.cueUncertaintyMs === metadata.cueUncertaintyMs &&
    context.videoDurationMs === metadata.videoDurationMs &&
    canonicalVideoValue(context.configuration) === canonicalVideoValue(metadata.configuration);
}
function capture(recording: SoloRecording, owner: SoloPlayOwner, videoDurationMs: number, files: SoloPlayFiles,
  verification?: SoloVideoVerification): Capture {
  const timing = recording?.gameId === "longest-sit" ? recording.hold : recording?.solo;
  const config = recording?.gameId === "longest-sit"
    ? snapshotConfiguration({ gameId: recording.gameId, stance: recording.hold?.stance })
    : snapshotConfiguration(recording?.solo?.config);
  if (!recording || !validId(recording.id) || !isGame(recording.gameId) || recording.durationSeconds !== 20 ||
    !timing || timing.captureSource !== "expo-camera-paws-v1" || timing.userId !== owner.userId || timing.dogId !== owner.dogId ||
    !validDate(timing.recordedAt) || !config || config.gameId !== recording.gameId ||
    (recording.gameId === "longest-sit" ? recording.solo !== undefined : recording.hold !== undefined) ||
    !isCompleteSoloRound(timing, videoDurationMs)) {
    throw new Error("Only a complete 20-second camera round for the current dog can be saved.");
  }
  const metadata = { id: recording.id, gameId: recording.gameId, ...owner, recordedAt: timing.recordedAt,
    videoDurationMs, configuration: config, cueVideoMs: timing.cueVideoMs, cueUncertaintyMs: timing.cueUncertaintyMs };
  if (verification !== undefined && (!isAuthenticatedSoloVideoResponse(verification) || !verificationMatches(verification, metadata))) {
    throw new Error("Only the authenticated check for this exact recording can be saved as its result.");
  }
  return Object.freeze({ ...metadata,
    roundDurationMs: 20000, verificationStatus: verification?.assessment.status ?? "unverified",
    scoreMs: verification?.assessment.scoreMs ?? null, ...(verification ? { verification } : {}), localOnly: true,
    configuration: config, cueVideoMs: timing.cueVideoMs, cueUncertaintyMs: timing.cueUncertaintyMs,
    ...sourceFile(recording.uri, files) });
}
function readEntry(value: unknown, owner: SoloPlayOwner): Entry | null {
  if (!object(value) || !object(value.record) || typeof value.fileName !== "string" || !savedName.test(value.fileName) ||
    typeof value.sourceName !== "string" || !cameraName.test(value.sourceName)) return null;
  const v = value.record, config = snapshotConfiguration(v.configuration);
  if (!validId(v.id) || !config || v.gameId !== config.gameId || v.userId !== owner.userId || v.dogId !== owner.dogId ||
    !validDate(v.recordedAt) || !validDate(v.savedAt) || v.roundDurationMs !== 20000 ||
    v.localOnly !== true ||
    typeof v.cueVideoMs !== "number" || typeof v.cueUncertaintyMs !== "number" || typeof v.videoDurationMs !== "number" ||
    !isCompleteSoloRound({ cueVideoMs: v.cueVideoMs, cueUncertaintyMs: v.cueUncertaintyMs, elapsedSeconds: 20, capped: true }, v.videoDurationMs)) return null;
  let verification: SoloVideoVerification | undefined;
  if (v.verificationStatus === "unverified") {
    if (v.scoreMs !== null || v.verification !== undefined) return null;
  } else {
    try {
      verification = parseSoloVideoReceipt(v.verification);
      if (verification.assessment.status !== v.verificationStatus || verification.assessment.scoreMs !== v.scoreMs ||
        !verificationMatches(verification, { id: v.id, ...owner, recordedAt: v.recordedAt, configuration: config,
          videoDurationMs: v.videoDurationMs, cueVideoMs: v.cueVideoMs, cueUncertaintyMs: v.cueUncertaintyMs })) return null;
    } catch { return null; }
  }
  return { fileName: value.fileName, sourceName: value.sourceName, record: Object.freeze({ id: v.id,
    ...owner, gameId: config.gameId, recordedAt: v.recordedAt, savedAt: v.savedAt, videoDurationMs: v.videoDurationMs,
    roundDurationMs: 20000, verificationStatus: verification?.assessment.status ?? "unverified",
    scoreMs: verification?.assessment.scoreMs ?? null, ...(verification ? { verification } : {}), localOnly: true, configuration: config,
    cueVideoMs: v.cueVideoMs, cueUncertaintyMs: v.cueUncertaintyMs }) };
}
const readableVideo = (info: { exists: boolean; isDirectory?: boolean; size?: number }): info is { exists: true; isDirectory: false; size: number } =>
  info.exists && info.isDirectory === false && typeof info.size === "number" && Number.isFinite(info.size) && info.size > 0;

/** Local video history. New judged results require the authenticated receipt;
 * legacy unverified records remain readable without being promoted to scores. */
export function createSoloPlayRecordsStore(storage: Storage, files: SoloPlayFiles) {
  let pending = queues.get(storage);
  if (!pending) { pending = new Map(); queues.set(storage, pending); }
  const serial = <T>(key: string, action: () => Promise<T>): Promise<T> => {
    const operation = (pending!.get(key) ?? Promise.resolve()).catch(() => undefined).then(action);
    pending!.set(key, operation);
    const release = () => { if (pending!.get(key) === operation) pending!.delete(key); };
    void operation.then(release, release);
    return operation;
  };
  const videoUri = (entry: Entry) => new URL(entry.fileName, directory(files.documentDirectory, "solo-play-records/")).href;
  const publicRecord = (entry: Entry): SoloPlayRecord => Object.freeze({ ...entry.record, videoUri: videoUri(entry) });
  const read = async (owner: SoloPlayOwner, key: string): Promise<Entry[]> => {
    const raw = await storage.getItem(key);
    if (raw === null) return [];
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new Error("Saved plays could not be read. They were not replaced."); }
    if (!object(value) || value.version !== 1 || !object(value.owner) || value.owner.userId !== owner.userId ||
      value.owner.dogId !== owner.dogId || !Array.isArray(value.records)) throw new Error("Saved plays have an unsupported format. They were not replaced.");
    const ids = new Set<string>(), names = new Set<string>();
    return value.records.map(value => {
      const entry = readEntry(value, owner);
      if (!entry || ids.has(entry.record.id) || names.has(entry.fileName)) throw new Error("A saved play is invalid. Records were not replaced.");
      ids.add(entry.record.id); names.add(entry.fileName);
      return entry;
    });
  };
  return {
    async save(recording: SoloRecording, owner: SoloPlayOwner, videoDurationMs: number, isCurrent?: () => boolean,
      verification?: SoloVideoVerification): Promise<SoloPlayRecord> {
      const capturedOwner = { ...owner }, key = storageKey(capturedOwner);
      checkCurrent(isCurrent);
      // Copy all caller-owned data before awaiting or entering the write queue.
      const input = capture(recording, capturedOwner, videoDurationMs, files, verification);
      return serial(key, async () => {
        checkCurrent(isCurrent);
        const entries = await read(capturedOwner, key);
        checkCurrent(isCurrent);
        const existing = entries.find(entry => entry.record.id === input.id);
        if (existing) {
          const previous = existing.record;
          if (existing.sourceName !== input.sourceName || previous.gameId !== input.gameId || previous.recordedAt !== input.recordedAt ||
            previous.videoDurationMs !== input.videoDurationMs || previous.cueVideoMs !== input.cueVideoMs ||
            previous.cueUncertaintyMs !== input.cueUncertaintyMs || JSON.stringify(previous.configuration) !== JSON.stringify(input.configuration) ||
            canonicalVideoValue(previous.verification) !== canonicalVideoValue(input.verification)) {
            throw new Error("This recording already has different play details. It was not overwritten.");
          }
          const info = await files.getInfoAsync(videoUri(existing));
          checkCurrent(isCurrent);
          if (!readableVideo(info)) throw new Error("The saved video is no longer available on this device.");
          return publicRecord(existing);
        }
        const root = directory(files.documentDirectory, "solo-play-records/").href;
        const original = await files.getInfoAsync(input.sourceUri);
        checkCurrent(isCurrent);
        if (!readableVideo(original)) throw new Error("The camera video is missing or empty. The play was not saved.");
        await files.makeDirectoryAsync(root, { intermediates: true });
        checkCurrent(isCurrent);
        const extension = input.sourceName.toLowerCase().endsWith(".mov") ? "mov" : "mp4";
        const fileName = `play-${Date.now().toString(36)}-${(++fileSequence).toString(36)}-${Math.random().toString(36).slice(2, 12)}.${extension}`;
        const destination = new URL(fileName, root).href;
        if ((await files.getInfoAsync(destination)).exists) throw new Error("A video storage name collided. Try saving again.");
        checkCurrent(isCurrent);
        try {
          await files.copyAsync({ from: input.sourceUri, to: destination });
          checkCurrent(isCurrent);
          const copied = await files.getInfoAsync(destination);
          checkCurrent(isCurrent);
          if (!readableVideo(copied) || copied.size !== original.size) throw new Error("The video copy was incomplete. The play was not saved.");
          const { sourceUri: _uri, sourceName, ...metadata } = input;
          const entry: Entry = { record: Object.freeze({ ...metadata, savedAt: new Date().toISOString() }), fileName, sourceName };
          const saved = publicRecord(entry);
          checkCurrent(isCurrent);
          await storage.setItem(key, JSON.stringify({ version: 1, owner: capturedOwner, records: [...entries, entry] }));
          // A successful write is committed even if the screen changes while setItem is in flight.
          return saved;
        } catch (error) {
          try { await files.deleteAsync(destination, { idempotent: true }); }
          catch { throw new Error("The play was not saved, and its incomplete local video copy could not be removed. The original recording is still available."); }
          throw error;
        }
      });
    },
    async list(owner: SoloPlayOwner, gameId?: SoloPlayGameId): Promise<SoloPlayRecord[]> {
      const capturedOwner = { ...owner }, key = storageKey(capturedOwner);
      if (gameId !== undefined && !isGame(gameId)) throw new Error("Choose a supported Solo game.");
      return serial(key, async () => (await read(capturedOwner, key)).filter(entry => gameId === undefined || entry.record.gameId === gameId)
        .map(publicRecord).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt) || b.savedAt.localeCompare(a.savedAt)));
    },
    async get(owner: SoloPlayOwner, id: string): Promise<SoloPlayRecord | null> {
      const capturedOwner = { ...owner }, key = storageKey(capturedOwner);
      if (!validId(id)) throw new Error("Choose a saved play.");
      return serial(key, async () => {
        const entry = (await read(capturedOwner, key)).find(entry => entry.record.id === id);
        return entry ? publicRecord(entry) : null;
      });
    },
  };
}

const playStore = createSoloPlayRecordsStore(AsyncStorage, FileSystem);
export const saveSoloPlayRecord = playStore.save;
export const listSoloPlayRecords = playStore.list;
export const getSoloPlayRecord = playStore.get;
