const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Wait for a fresh native pose-stream frame before starting the movie output.
 * This is stream readiness, not dog visibility or successful posture detection.
 * The native host-clock barrier excludes inference begun before the handoff. */
export function createSoloCameraPreparation(timeoutMs = 5000) {
  let barrier: number | null = null;
  let settled = false;
  let failure: Error | null = null;
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  const cancel = (message = "Camera preparation was cancelled.") => {
    failure ??= new Error(message);
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    reject(failure);
  };
  const timeout = setTimeout(() => cancel("The camera pose stream did not become ready. Try again."), timeoutMs);
  return {
    promise,
    cancel,
    setClock(clock: unknown) {
      if (settled) return;
      if (!object(clock) || clock.recording !== false || !finite(clock.hostTimestampMs) || clock.hostTimestampMs <= 0) {
        cancel("The camera preparation clock was unavailable.");
        return;
      }
      barrier = clock.hostTimestampMs;
    },
    receive(event: unknown): boolean {
      if (settled || !object(event)) return false;
      const value = "nativeEvent" in event ? event.nativeEvent : event;
      if (!object(value)) return false;
      if (value.availability === "unavailable") { cancel("The camera pose stream is unavailable. Try again."); return false; }
      if (barrier === null || !finite(value.hostTimestampMs) || value.hostTimestampMs < barrier ||
          !finite(value.timestampMs) || value.timestampMs < 0 ||
          !finite(value.frameWidth) || !finite(value.frameHeight) || value.frameWidth <= 0 || value.frameHeight <= 0 ||
          !finite(value.animalCount) || !Number.isInteger(value.animalCount) || value.animalCount < 0 ||
          (value.state !== "pose" && value.state !== "unknown") || !object(value.keypoints)) return false;
      settled = true;
      clearTimeout(timeout);
      resolve();
      return true;
    },
    assertReady() {
      // A stop may arrive after promise resolution but before its continuation.
      if (failure) throw failure;
      if (!settled || barrier === null) throw new Error("Camera preparation has not completed.");
    },
  };
}

export type SoloCameraPreparation = ReturnType<typeof createSoloCameraPreparation>;
