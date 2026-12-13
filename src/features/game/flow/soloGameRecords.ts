import { isSupportedDogPoseSource } from "../../dog-perception/provider";
import type { DogPoseSource } from "../../dog-perception/types";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  isSoloGameConfig, isVerifiedSoloGameResult, SOLO_GAME_METHOD, SOLO_GAME_RULES_VERSION,
  type SoloGameConfig, type SoloGameVerification, type SoloVerifiedGameId,
} from "./soloGameVerification";

export type SoloGameScope = Readonly<{ userId: string; dogId: string }>;
export type SoloGameRecordRulesVersion = "solo-evidence-v1" | "solo-evidence-v2" | typeof SOLO_GAME_RULES_VERSION;
export type SoloGameRecord = Readonly<SoloGameScope & {
  recordingId: string;
  gameId: SoloVerifiedGameId;
  config: SoloGameConfig;
  metric: SoloGameVerification["metric"];
  scoreMs: number;
  startMs: number;
  endMs: number;
  capped: boolean;
  reasonCode: string;
  recordedAt: string;
  method: typeof SOLO_GAME_METHOD;
  rulesVersion: SoloGameRecordRulesVersion;
  source: DogPoseSource;
  nativeVersion: 1;
}>;
export type SoloGameRecords = { records: SoloGameRecord[] };
type Store = Pick<typeof AsyncStorage, "getItem" | "setItem">;
type SaveInput = { recordingId: string; result: SoloGameVerification; recordedAt?: string };
type SaveOptions = { shouldSave?: () => boolean };

export class SoloGameSaveCancelledError extends Error {
  constructor() { super("The profile or screen changed before the record could be saved."); this.name = "SoloGameSaveCancelledError"; }
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const validId = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 200;
const validDate = (value: unknown): value is string => typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const checkCurrent = (options?: SaveOptions) => { if (options?.shouldSave && !options.shouldSave()) throw new SoloGameSaveCancelledError(); };
const metricByGame = { "trick-combo": "combo_time", "spot-sprint": "zone_hold", "red-light-green-light": "finish_time" } as const;
const completionByGame = { "trick-combo": "combo_completed", "spot-sprint": "zone_observed", "red-light-green-light": "green_finish" } as const;

function storageKey(scope: SoloGameScope): string {
  if (!scope || !validId(scope.userId) || !validId(scope.dogId)) throw new Error("A signed-in user and dog are required for game records.");
  return `paws:solo-game:v1:${encodeURIComponent(scope.userId)}:${encodeURIComponent(scope.dogId)}`;
}

function snapshotConfig(config: SoloGameConfig): SoloGameConfig {
  return Object.freeze({ gameId: config.gameId,
    ...(config.tricks ? { tricks: Object.freeze([...config.tricks]) } : {}),
    ...(config.targetPolygon ? { targetPolygon: Object.freeze(config.targetPolygon.map(point => Object.freeze({ x: point.x, y: point.y }))) } : {}),
    ...(config.targetFrameSize ? { targetFrameSize: Object.freeze({ width: config.targetFrameSize.width, height: config.targetFrameSize.height }) } : {}),
  });
}

function readRecord(value: unknown, scope: SoloGameScope): SoloGameRecord | null {
  if (!object(value) || value.userId !== scope.userId || value.dogId !== scope.dogId || !validId(value.recordingId) ||
      !isSoloGameConfig(value.config) || value.gameId !== value.config.gameId || value.metric !== metricByGame[value.config.gameId] ||
      !finite(value.scoreMs) || !Number.isInteger(value.scoreMs) || value.scoreMs <= 0 ||
      !finite(value.startMs) || !finite(value.endMs) || value.startMs < 0 || value.endMs <= value.startMs ||
      value.scoreMs !== Math.floor(value.endMs - value.startMs) || typeof value.capped !== "boolean" ||
      value.reasonCode !== completionByGame[value.config.gameId] || value.capped !== (value.config.gameId === "spot-sprint") ||
      !validDate(value.recordedAt) || value.method !== SOLO_GAME_METHOD ||
      (value.rulesVersion !== SOLO_GAME_RULES_VERSION && value.rulesVersion !== "solo-evidence-v1" && value.rulesVersion !== "solo-evidence-v2") ||
      !isSupportedDogPoseSource(value.source) || value.nativeVersion !== 1) return null;
  return Object.freeze({ recordingId: value.recordingId, userId: scope.userId, dogId: scope.dogId,
    gameId: value.config.gameId, config: snapshotConfig(value.config), metric: metricByGame[value.config.gameId],
    scoreMs: value.scoreMs, startMs: value.startMs, endMs: value.endMs, capped: value.capped, reasonCode: completionByGame[value.config.gameId],
    recordedAt: value.recordedAt, method: SOLO_GAME_METHOD, rulesVersion: value.rulesVersion, source: value.source, nativeVersion: 1 });
}

const summarize = (records: SoloGameRecord[]): SoloGameRecords => ({ records: [...records].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)) });

/** Local records only. A write failure never produces a successful save or updates cached results. */
export function createSoloGameRecordsStore(storage: Store) {
  const pending = new Map<string, Promise<unknown>>();
  const serial = <T>(key: string, action: () => Promise<T>): Promise<T> => {
    const operation = (pending.get(key) ?? Promise.resolve()).catch(() => undefined).then(action);
    pending.set(key, operation);
    void operation.then(() => { if (pending.get(key) === operation) pending.delete(key); },
      () => { if (pending.get(key) === operation) pending.delete(key); });
    return operation;
  };
  const read = async (scope: SoloGameScope, key: string): Promise<SoloGameRecord[]> => {
    const raw = await storage.getItem(key);
    if (raw === null) return [];
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new Error("Saved game records could not be read. They were not replaced."); }
    if (!object(value) || value.version !== 1 || !object(value.scope) || value.scope.userId !== scope.userId ||
        value.scope.dogId !== scope.dogId || !Array.isArray(value.records)) {
      throw new Error("Saved game records have an unsupported format. They were not replaced.");
    }
    const ids = new Set<string>();
    return value.records.map(item => {
      const record = readRecord(item, scope);
      if (!record || ids.has(record.recordingId)) throw new Error("A saved game record could not be verified. Records were not replaced.");
      ids.add(record.recordingId);
      return record;
    });
  };
  return {
    load(scope: SoloGameScope): Promise<SoloGameRecords> {
      const capturedScope = { ...scope }, key = storageKey(capturedScope);
      return serial(key, async () => summarize(await read(capturedScope, key)));
    },
    save(scope: SoloGameScope, input: SaveInput, options?: SaveOptions): Promise<SoloGameRecords & { record: SoloGameRecord; alreadySaved: boolean }> {
      const capturedScope = { ...scope }, key = storageKey(capturedScope);
      const { recordingId, result } = input;
      if (!validId(recordingId) || !isVerifiedSoloGameResult(result)) {
        return Promise.reject(new Error("Only a completed on-device game check can create a game record."));
      }
      const recordedAt = input.recordedAt ?? new Date().toISOString();
      const record = readRecord({ ...capturedScope, recordingId, gameId: result.gameId, config: result.config,
        metric: result.metric, scoreMs: result.scoreMs, startMs: result.startMs, endMs: result.endMs, capped: result.capped,
        reasonCode: result.reasonCode, recordedAt, method: result.method, rulesVersion: result.rulesVersion,
        source: result.source, nativeVersion: result.nativeVersion }, capturedScope);
      if (!record) return Promise.reject(new Error("The checked game result could not be saved."));
      return serial(key, async () => {
        checkCurrent(options);
        const records = await read(capturedScope, key);
        checkCurrent(options);
        const existing = records.find(item => item.recordingId === recordingId);
        if (existing) {
          if (existing.gameId !== record.gameId || existing.metric !== record.metric || existing.scoreMs !== record.scoreMs ||
              existing.startMs !== record.startMs || existing.endMs !== record.endMs || existing.capped !== record.capped ||
              existing.reasonCode !== record.reasonCode || existing.rulesVersion !== record.rulesVersion ||
              JSON.stringify(existing.config) !== JSON.stringify(record.config)) {
            throw new Error("This recording already has a different checked result. It was not overwritten.");
          }
          return { ...summarize(records), record: existing, alreadySaved: true };
        }
        const updated = [...records, record];
        checkCurrent(options);
        await storage.setItem(key, JSON.stringify({ version: 1, scope: capturedScope, records: updated }));
        return { ...summarize(updated), record, alreadySaved: false };
      });
    },
  };
}

const recordsStore = createSoloGameRecordsStore(AsyncStorage);
export const loadSoloGameRecords = recordsStore.load;
export const saveSoloGameRecord = recordsStore.save;
