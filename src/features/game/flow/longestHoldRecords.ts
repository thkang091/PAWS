import { isSupportedDogPoseSource } from "../../dog-perception/provider";
import type { DogPoseSource } from "../../dog-perception/types";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  isVerifiedLongestHoldResult, LONGEST_HOLD_METHOD, LONGEST_HOLD_RULES_VERSION,
  type LongestHoldCompletionReason, type LongestHoldRulesVersion, type LongestHoldStance, type LongestHoldVerification,
} from "./longestHoldVerification";

export type LongestHoldScope = Readonly<{ userId: string; dogId: string }>;
export type LongestHoldRecord = Readonly<LongestHoldScope & {
  recordingId: string;
  stance: LongestHoldStance;
  heldMs: number;
  startMs: number;
  endMs: number;
  capped: boolean;
  reasonCode: LongestHoldCompletionReason;
  recordedAt: string;
  method: typeof LONGEST_HOLD_METHOD;
  rulesVersion: LongestHoldRulesVersion;
  source: DogPoseSource;
  nativeVersion: 1;
}>;
export type LongestHoldPersonalBests = { sit: LongestHoldRecord | null; down: LongestHoldRecord | null };
export type LongestHoldRecords = { records: LongestHoldRecord[]; personalBests: LongestHoldPersonalBests };
type Store = Pick<typeof AsyncStorage, "getItem" | "setItem">;
type SaveOptions = { shouldSave?: () => boolean };
type SaveInput = { recordingId: string; result: LongestHoldVerification; recordedAt?: string };

export class LongestHoldSaveCancelledError extends Error {
  constructor() { super("The profile or screen changed before the record could be saved."); this.name = "LongestHoldSaveCancelledError"; }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const validId = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 200;
const validDate = (value: unknown): value is string => typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const checkCurrent = (options?: SaveOptions) => { if (options?.shouldSave && !options.shouldSave()) throw new LongestHoldSaveCancelledError(); };

function storageKey(scope: LongestHoldScope): string {
  if (!scope || !validId(scope.userId) || !validId(scope.dogId)) throw new Error("A signed-in user and dog are required for personal records.");
  return `paws:longest-hold:v1:${encodeURIComponent(scope.userId)}:${encodeURIComponent(scope.dogId)}`;
}

function readRecord(value: unknown, scope: LongestHoldScope): LongestHoldRecord | null {
  if (!isObject(value) || value.userId !== scope.userId || value.dogId !== scope.dogId || !validId(value.recordingId) ||
      (value.stance !== "sit" && value.stance !== "down") || !finite(value.heldMs) || !Number.isInteger(value.heldMs) || value.heldMs < 600 ||
      !finite(value.startMs) || !finite(value.endMs) || value.startMs < 0 || value.endMs <= value.startMs ||
      value.heldMs !== Math.floor(value.endMs - value.startMs) || typeof value.capped !== "boolean" || !validDate(value.recordedAt) ||
      value.method !== LONGEST_HOLD_METHOD ||
      (value.rulesVersion !== LONGEST_HOLD_RULES_VERSION && value.rulesVersion !== "longest-hold-side-view-v1" &&
        value.rulesVersion !== "longest-hold-side-view-v2" && value.rulesVersion !== "longest-hold-side-view-v3") ||
      !isSupportedDogPoseSource(value.source) || value.nativeVersion !== 1) return null;
  // Earlier v1 records could only finish at a posture break or the capture cap.
  const reasonCode = value.reasonCode === undefined && value.rulesVersion === "longest-hold-side-view-v1"
    ? (value.capped ? "cap_reached" : "posture_break") : value.reasonCode;
  if ((reasonCode !== "posture_break" && reasonCode !== "cap_reached" && reasonCode !== "recording_ended" && reasonCode !== "visibility_lost") ||
      (reasonCode === "visibility_lost" && value.rulesVersion !== "longest-hold-side-view-v3" && value.rulesVersion !== LONGEST_HOLD_RULES_VERSION) ||
      (value.capped !== (reasonCode !== "posture_break"))) return null;
  return Object.freeze({ recordingId: value.recordingId, userId: scope.userId, dogId: scope.dogId,
    stance: value.stance, heldMs: value.heldMs, startMs: value.startMs, endMs: value.endMs, capped: value.capped, reasonCode,
    recordedAt: value.recordedAt, method: LONGEST_HOLD_METHOD, rulesVersion: value.rulesVersion,
    source: value.source, nativeVersion: 1 });
}

function summarize(records: LongestHoldRecord[]): LongestHoldRecords {
  const personalBests: LongestHoldPersonalBests = { sit: null, down: null };
  records.forEach(record => {
    // Preserve historical records without comparing different verification rules.
    if (record.rulesVersion !== LONGEST_HOLD_RULES_VERSION) return;
    const previous = personalBests[record.stance];
    if (!previous || record.heldMs > previous.heldMs) personalBests[record.stance] = record;
  });
  return { records: [...records].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)), personalBests };
}

/** One storage item per account/dog; no in-memory PB changes before a successful write. */
export function createLongestHoldRecordsStore(storage: Store) {
  const pending = new Map<string, Promise<unknown>>();
  const serial = <T>(key: string, action: () => Promise<T>): Promise<T> => {
    const operation = (pending.get(key) ?? Promise.resolve()).catch(() => undefined).then(action);
    pending.set(key, operation);
    void operation.then(() => { if (pending.get(key) === operation) pending.delete(key); },
      () => { if (pending.get(key) === operation) pending.delete(key); });
    return operation;
  };
  const read = async (scope: LongestHoldScope, key: string): Promise<LongestHoldRecord[]> => {
    const raw = await storage.getItem(key);
    if (raw === null) return [];
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new Error("Saved personal records could not be read. They were not replaced."); }
    if (!isObject(value) || value.version !== 1 || !isObject(value.scope) || value.scope.userId !== scope.userId ||
        value.scope.dogId !== scope.dogId || !Array.isArray(value.records)) {
      throw new Error("Saved personal records have an unsupported format. They were not replaced.");
    }
    const ids = new Set<string>();
    return value.records.map(item => {
      const record = readRecord(item, scope);
      if (!record || ids.has(record.recordingId)) throw new Error("A saved personal record could not be verified. Records were not replaced.");
      ids.add(record.recordingId);
      return record;
    });
  };
  return {
    load(scope: LongestHoldScope): Promise<LongestHoldRecords> {
      const capturedScope = { ...scope }, key = storageKey(capturedScope);
      return serial(key, async () => summarize(await read(capturedScope, key)));
    },
    save(scope: LongestHoldScope, input: SaveInput, options?: SaveOptions): Promise<LongestHoldRecords & { record: LongestHoldRecord; alreadySaved: boolean }> {
      const capturedScope = { ...scope }, key = storageKey(capturedScope);
      const { recordingId, result } = input;
      if (!validId(recordingId) || !isVerifiedLongestHoldResult(result)) {
        return Promise.reject(new Error("Only a completed on-device posture check can create a personal record."));
      }
      const recordedAt = input.recordedAt ?? new Date().toISOString();
      if (!validDate(recordedAt)) return Promise.reject(new Error("The recording date is invalid."));
      const record = readRecord({ ...capturedScope, recordingId, stance: result.stance, heldMs: result.heldMs,
        startMs: result.startMs, endMs: result.endMs, capped: result.capped, reasonCode: result.reasonCode, recordedAt,
        method: result.method, rulesVersion: result.rulesVersion, source: result.source, nativeVersion: result.nativeVersion }, capturedScope);
      if (!record) return Promise.reject(new Error("The checked hold time could not be saved."));
      return serial(key, async () => {
        checkCurrent(options);
        const records = await read(capturedScope, key);
        checkCurrent(options);
        const existing = records.find(item => item.recordingId === recordingId);
        if (existing) {
          if (existing.stance !== record.stance || existing.heldMs !== record.heldMs || existing.startMs !== record.startMs ||
              existing.endMs !== record.endMs || existing.capped !== record.capped || existing.reasonCode !== record.reasonCode ||
              existing.rulesVersion !== record.rulesVersion) {
            throw new Error("This recording already has a different checked result. It was not overwritten.");
          }
          return { ...summarize(records), record: existing, alreadySaved: true };
        }
        const updated = [...records, record];
        // One awaited replacement: an error never updates a cached personal best.
        checkCurrent(options);
        await storage.setItem(key, JSON.stringify({ version: 1, scope: capturedScope, records: updated }));
        return { ...summarize(updated), record, alreadySaved: false };
      });
    },
  };
}

const recordsStore = createLongestHoldRecordsStore(AsyncStorage);
export const loadLongestHoldRecords = recordsStore.load;
export const saveLongestHoldRecord = recordsStore.save;
