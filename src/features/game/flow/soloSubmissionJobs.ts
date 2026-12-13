import type { SoloRecording } from "./soloRecording";
import type { SoloPlayOwner, SoloPlayRecord } from "./soloPlayRecords";
import type { SoloVideoProgress, SoloVideoTargetReference, SoloVideoVerification } from "./soloVideoVerification";

export type SoloSubmissionInput = {
  recording: SoloRecording; owner: SoloPlayOwner; videoDurationMs: number;
  targetReference?: SoloVideoTargetReference;
};
export type SoloSubmissionJob = Readonly<{
  id: string; recordingId: string; gameId: SoloRecording["gameId"];
  phase: "preparing" | "uploading" | "analyzing" | "saving" | "ready" | "error";
  /** Sticky handoff marker: navigation must not depend on upload completion. */
  uploadStarted: boolean;
  sent: boolean; recordId?: string; error?: string;
}>;
type Dependencies = {
  owner(): SoloPlayOwner | null;
  retain(recordingId: string, expectedUri: string): () => void;
  verify(input: SoloSubmissionInput & {
    isCurrent: () => boolean; onProgress: (stage: SoloVideoProgress) => void;
  }): Promise<SoloVideoVerification>;
  save(recording: SoloRecording, owner: SoloPlayOwner, videoDurationMs: number,
    isCurrent: () => boolean, verification: SoloVideoVerification): Promise<SoloPlayRecord>;
};
type Entry = {
  input: SoloSubmissionInput; key: string; view: SoloSubmissionJob;
  release: (() => void) | null; pending: boolean; removed: boolean; attempt: number;
  receipt?: SoloVideoVerification;
};
const sameOwner = (a: SoloPlayOwner | null, b: SoloPlayOwner) => a?.userId === b.userId && a.dogId === b.dogId;
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) =>
  item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);

/** App-session jobs, deliberately independent of screen focus and navigation.
 * A ready notice means both the authenticated check and local record save finished. */
export function createSoloSubmissionJobs(deps: Dependencies) {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  let snapshot: readonly SoloSubmissionJob[] = Object.freeze([]);
  const publish = () => {
    snapshot = Object.freeze([...entries.values()].filter(entry => !entry.removed && sameOwner(deps.owner(), entry.input.owner)).map(entry => entry.view));
    listeners.forEach(listener => listener());
  };
  const release = (entry: Entry) => { entry.release?.(); entry.release = null; };
  const update = (entry: Entry, patch: Partial<SoloSubmissionJob>) => {
    if (entry.removed) return;
    entry.view = Object.freeze({ ...entry.view, ...patch });
    publish();
  };
  const remove = (entry: Entry) => {
    entry.removed = true;
    entries.delete(entry.view.id);
    // isCurrent becomes false immediately, but the file stays alive until the
    // transport has acknowledged cancellation and any local copy has settled.
    if (!entry.pending) release(entry);
  };
  const run = (entry: Entry) => {
    if (entry.pending || entry.removed || !sameOwner(deps.owner(), entry.input.owner)) return;
    entry.pending = true;
    const attempt = ++entry.attempt;
    update(entry, { phase: entry.receipt ? "saving" : "preparing", error: undefined });
    const isCurrent = () => entry.pending && entry.attempt === attempt && !entry.removed && sameOwner(deps.owner(), entry.input.owner);
    void Promise.resolve().then(async () => {
      if (!isCurrent()) return;
      if (!entry.receipt) {
        const receipt = await deps.verify({ ...entry.input, isCurrent,
          onProgress: stage => {
            if (!isCurrent() || entry.receipt) return;
            update(entry, { phase: stage === "checking" ? "analyzing" : stage,
              uploadStarted: entry.view.uploadStarted || stage === "uploading" || stage === "checking",
              sent: entry.view.sent || stage === "checking" });
          },
        });
        if (!isCurrent()) return;
        entry.receipt = receipt;
      }
      update(entry, { phase: "saving", uploadStarted: true, sent: true });
      const saved = await deps.save(entry.input.recording, entry.input.owner, entry.input.videoDurationMs, isCurrent, entry.receipt);
      if (!isCurrent()) return;
      update(entry, { phase: "ready", recordId: saved.id, sent: true });
    }).catch(error => {
      if (!isCurrent()) return;
      update(entry, { phase: "error", error: entry.receipt
        ? "Your video was checked, but the result couldn’t be saved. Tap to try saving again."
        : error instanceof Error ? error.message : "Couldn’t analyze your video. Tap to try again." });
    }).finally(() => {
      entry.pending = false;
      if (entry.removed || entry.view.phase === "ready" || !sameOwner(deps.owner(), entry.input.owner)) release(entry);
    });
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** Call after owner changes; live owner checks also prevent late writes before this cleanup. */
    syncOwner() {
      for (const entry of entries.values()) if (!sameOwner(deps.owner(), entry.input.owner)) remove(entry);
      publish();
    },
    submit(input: SoloSubmissionInput): string {
      if (!sameOwner(deps.owner(), input.owner)) throw new Error("Switch back to the dog and account that recorded this round.");
      const id = `submission:${input.recording.id}`;
      const key = canonical(input);
      const previous = entries.get(id);
      if (previous) {
        if (previous.key !== key) throw new Error("This round has already been submitted with different review settings.");
        if (previous.view.phase === "error") run(previous);
        return id;
      }
      // Copy caller-owned settings before navigation or later UI edits.
      const captured = JSON.parse(JSON.stringify(input)) as SoloSubmissionInput;
      const entry: Entry = { input: captured, key, pending: false, removed: false, attempt: 0,
        release: deps.retain(captured.recording.id, captured.recording.uri), view: Object.freeze({ id, recordingId: captured.recording.id,
          gameId: captured.recording.gameId, phase: "preparing", uploadStarted: false, sent: false }) };
      entries.set(id, entry);
      run(entry);
      return id;
    },
    retry(id: string) {
      const entry = entries.get(id);
      if (entry?.view.phase === "error") run(entry);
    },
    dismiss(id: string) {
      const entry = entries.get(id);
      if (entry) { remove(entry); publish(); }
    },
    dispose() {
      for (const entry of entries.values()) remove(entry);
      publish();
    },
  };
}
