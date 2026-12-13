import { useSyncExternalStore } from "react";
import type { SoloSubmissionJob } from "./soloSubmissionJobs";

type Preview = Readonly<{ phase: SoloSubmissionJob["phase"] }>;
let preview: Preview | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => __DEV__ ? preview : null;

/** Explicit visual QA only. Never enters the submission manager or saves a result. */
export function showSoloSubmissionPreview(phase: SoloSubmissionJob["phase"]) {
  if (!__DEV__) return;
  preview = Object.freeze({ phase }); emit();
}
export function clearSoloSubmissionPreview() {
  if (!__DEV__ || !preview) return;
  preview = null; emit();
}
export function useSoloSubmissionPreview() {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
