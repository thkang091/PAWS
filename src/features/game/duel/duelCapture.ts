type Clip = { uri: string };
type Options = {
  startsAtMs: number;
  endsAtMs: number;
  serverNowMs: number;
  record: () => Promise<Clip>;
  stop: () => void;
  acknowledge: () => Promise<boolean>;
  complete: (clip: Clip) => void;
  discard: (uri: string) => void;
  interrupted: (message: string) => void;
  now?: () => number;
};

/** Only a native-started recording that covers the entire scheduled round may be reviewed. */
export function createDuelCapture(options: Options) {
  const now = options.now ?? (() => performance.now());
  const anchor = now();
  const serverNow = () => options.serverNowMs + now() - anchor;
  let started = false;
  let cancelled = false;
  let nativeStarted = false;
  let acknowledged = false;
  let ending = false;
  let finished = false;
  let stopRequested = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let finalization: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (timer) clearInterval(timer);
    if (finalization) clearTimeout(finalization);
    timer = null; finalization = null;
  };
  const stop = () => {
    if (!started || stopRequested || finished) return;
    stopRequested = true;
    try { options.stop(); } catch { /* Camera teardown can precede cancellation. */ }
  };
  const cancel = () => { cancelled = true; clear(); stop(); };
  const fail = (message: string) => {
    if (cancelled || finished) return;
    cancel(); options.interrupted(message);
  };
  const tick = () => {
    if (cancelled || finished || ending) return;
    const time = serverNow();
    if (time >= options.startsAtMs && (!nativeStarted || !acknowledged)) {
      fail("Both cameras need to be recording before the start. Try this round again.");
      return;
    }
    if (time < options.endsAtMs) return;
    ending = true;
    if (timer) clearInterval(timer);
    timer = null;
    stop();
    finalization = setTimeout(() => fail("The recording could not finish. Try this round again."), 12_000);
  };
  return {
    start() {
      if (started || cancelled || finished) return;
      if (!Number.isFinite(options.startsAtMs) || !Number.isFinite(options.endsAtMs) ||
          !Number.isFinite(options.serverNowMs) || options.endsAtMs - options.startsAtMs < 20_000 ||
          options.endsAtMs - options.startsAtMs > 60_000 || serverNow() >= options.startsAtMs) {
        fail("The start was missed. Both players can retry this round."); return;
      }
      started = true;
      timer = setInterval(tick, 50);
      let promise: Promise<Clip>;
      try { promise = options.record(); }
      catch { fail("The camera could not start recording."); return; }
      void promise.then(clip => {
        if (cancelled || !ending || !nativeStarted || !acknowledged || !clip?.uri) {
          if (clip?.uri) options.discard(clip.uri);
          fail("The recording stopped before the round finished.");
          return;
        }
        finished = true; clear(); options.complete(clip);
      }, () => fail("Recording failed. Both players can retry this round."));
    },
    nativeStarted() {
      if (!started || cancelled || finished || nativeStarted) return;
      if (serverNow() >= options.startsAtMs) {
        fail("The camera started too late. Try this round again."); return;
      }
      nativeStarted = true;
      void options.acknowledge().then(ok => {
        if (cancelled || finished) return;
        if (!ok || serverNow() >= options.startsAtMs) {
          fail("Camera readiness could not be shared before the start."); return;
        }
        acknowledged = true;
      }, () => fail("Camera readiness could not be shared before the start."));
    },
    cancel,
    get pending() { return started && !finished && !cancelled; },
  };
}
