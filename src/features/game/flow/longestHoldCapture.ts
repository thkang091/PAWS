export type HoldCapturePhase = "setup" | "starting" | "countdown" | "cueing" | "running" | "finishing" | "reviewing" | "interrupted";
export type HoldCaptureSnapshot = { phase: HoldCapturePhase; countdown: number; elapsed: number; error: string | null; capturePending: boolean };
export type RecordingClock = { recording: boolean; videoElapsedMs: number; hostTimestampMs: number };
export type HoldCaptureTiming = { cueVideoMs: number; cueUncertaintyMs: number; elapsedSeconds: number; capped: boolean };
type Clip = { uri: string };
type Options = {
  timeLimit: number;
  record: () => Promise<Clip>;
  stop: () => void;
  markCue: () => Promise<RecordingClock>;
  onComplete: (clip: Clip, timing: HoldCaptureTiming) => void;
  onDiscard: (uri: string) => void;
  now?: () => number;
};

// The recording starts before Ready; gameplay starts only after a native clock read.
// Other games can adopt this lifecycle without using the hold-specific score rules.
export function createLongestHoldCapture(options: Options) {
  if (!Number.isFinite(options.timeLimit) || options.timeLimit <= 0) throw new Error("Invalid round limit");
  const now = options.now ?? (() => performance.now());
  let snapshot: HoldCaptureSnapshot = { phase: "setup", countdown: 3, elapsed: 0, error: null, capturePending: false };
  const listeners = new Set<() => void>();
  let epoch = 0;
  let pending: { epoch: number; stopping: boolean } | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let deadline: ReturnType<typeof setTimeout> | null = null;
  let countdownAt = 0;
  let cueAt = 0;
  let timing: HoldCaptureTiming | null = null;
  const publish = (patch: Partial<HoldCaptureSnapshot>) => { snapshot = { ...snapshot, ...patch }; listeners.forEach(fn => fn()); };
  const clear = () => { if (timer) clearInterval(timer); if (deadline) clearTimeout(deadline); timer = null; deadline = null; };
  const stop = () => { if (pending && !pending.stopping) { pending.stopping = true; try { options.stop(); } catch { /* Native teardown may win. */ } } };
  const interrupt = (error: string | null = null) => { epoch++; clear(); stop(); timing = null; publish({ phase: "interrupted", error }); };
  const reset = () => { interrupt(); publish({ phase: "setup", countdown: 3, elapsed: 0, error: null }); };
  const elapsed = () => Math.min(options.timeLimit, Math.max(0, (now() - cueAt) / 1000));
  const finish = () => {
    if (snapshot.phase !== "running" || !timing || elapsed() < options.timeLimit) return;
    // Only the timer can complete a round. A player's stop is an interruption.
    timing = { ...timing, elapsedSeconds: options.timeLimit, capped: true };
    clear(); publish({ phase: "finishing", elapsed: options.timeLimit }); stop();
    deadline = setTimeout(() => interrupt("The recording could not finish. Try again."), 10000);
  };
  const cue = async () => {
    if (snapshot.phase !== "countdown") return;
    publish({ phase: "cueing", countdown: 0 });
    const requestEpoch = epoch;
    const requestedAt = now();
    deadline = setTimeout(() => interrupt("The camera clock did not respond. Try again."), 3000);
    try {
      const clock = await options.markCue();
      if (epoch !== requestEpoch || (snapshot.phase as HoldCapturePhase) !== "cueing") return;
      const roundTrip = now() - requestedAt;
      if (!clock.recording || !Number.isFinite(clock.videoElapsedMs) || clock.videoElapsedMs <= 0 || roundTrip > 500) {
        interrupt("The start signal could not be timed reliably. Try again."); return;
      }
      if (deadline) clearTimeout(deadline); deadline = null;
      // Exclude the clock round trip and a conservative presentation margin from
      // the final pose interval. This is not a millisecond-accuracy guarantee.
      timing = { cueVideoMs: clock.videoElapsedMs, cueUncertaintyMs: roundTrip + 250, elapsedSeconds: 0, capped: false };
      cueAt = now(); publish({ phase: "running", elapsed: 0 });
    } catch { if (epoch === requestEpoch) interrupt("The start signal could not be timed. Try again."); }
  };
  const tick = () => {
    if (snapshot.phase === "countdown") {
      const left = Math.max(0, 3 - Math.floor((now() - countdownAt) / 1000));
      if (left === 0) void cue(); else if (left !== snapshot.countdown) publish({ countdown: left });
    } else if (snapshot.phase === "running") {
      if (elapsed() >= options.timeLimit) finish(); else publish({ elapsed: elapsed() });
    }
  };
  const recordingStarted = () => {
    if (snapshot.phase !== "starting" || !pending || pending.epoch !== epoch) return;
    if (deadline) clearTimeout(deadline); deadline = null;
    countdownAt = now(); publish({ phase: "countdown", countdown: 3 });
    timer = setInterval(tick, 100);
  };
  const start = () => {
    if (snapshot.phase !== "setup" || pending) return;
    epoch++; timing = null;
    const job = { epoch, stopping: false }; pending = job;
    publish({ phase: "starting", elapsed: 0, error: null, capturePending: true });
    deadline = setTimeout(() => interrupt("The camera did not start recording. Try again."), 10000);
    let recording: Promise<Clip>;
    try { recording = options.record(); } catch { pending = null; publish({ capturePending: false }); interrupt("Recording failed. Try again."); return; }
    void recording.then(clip => {
      if (pending === job) { pending = null; publish({ capturePending: false }); }
      const uri = typeof clip?.uri === "string" ? clip.uri.trim() : "";
      if (job.epoch !== epoch) { if (uri) options.onDiscard(uri); return; }
      clear();
      if (!uri || !timing || !["running", "finishing"].includes(snapshot.phase)) {
        if (uri) options.onDiscard(uri); interrupt("No complete round was recorded. Try again."); return;
      }
      if (snapshot.phase === "running") {
        // An unexpected native stop is an interruption, not a completed hold.
        options.onDiscard(uri); interrupt("Recording stopped before the round ended. Try again."); return;
      }
      publish({ phase: "reviewing" });
      try { options.onComplete({ uri }, timing); }
      catch { options.onDiscard(uri); interrupt("The recording could not open. Try again."); }
    }, () => { if (pending === job) { pending = null; publish({ capturePending: false }); } if (job.epoch === epoch) interrupt("Recording failed. Try again."); });
  };
  return { getSnapshot: () => snapshot, subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, start, recordingStarted, reset, interrupt };
}
