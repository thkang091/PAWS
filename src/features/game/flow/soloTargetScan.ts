import { validTargetScanResult, type TargetScanResult } from "./soloTargetGeometry";

/** Prefer an exact live-frame suggestion without removing the existing video scan.
 * Cancellation must prevent a delayed live response from starting a new recording.
 */
export async function scanSoloTarget({ live, legacy, isCancelled }: {
  live?: () => Promise<unknown>;
  legacy: () => Promise<unknown>;
  isCancelled: () => boolean;
}): Promise<TargetScanResult> {
  const check = () => { if (isCancelled()) throw new Error("Scan cancelled"); };
  check();
  if (live) {
    try {
      const result = await live();
      check();
      if (validTargetScanResult(result) && result.version === 2 && result.selectedIndex !== null) return result;
    } catch { check(); }
  }
  check();
  const result = await legacy();
  check();
  if (!validTargetScanResult(result) || result.version !== 1) throw new Error("Invalid target scan result");
  return result;
}
