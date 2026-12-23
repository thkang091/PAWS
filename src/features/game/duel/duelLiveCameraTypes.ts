export type DuelLiveCameraFrame = {
  jpegBase64: string;
  width: number;
  height: number;
  frameSeq: number;
  /** Midpoint of the capture interval, not an exact native exposure timestamp. */
  capturedMonotonicMs: number;
  captureStartedMonotonicMs: number;
  captureEndedMonotonicMs: number;
  timingUncertaintyMs: number;
};

export type DuelLiveCameraHandle = {
  capture: (signal?: AbortSignal) => Promise<DuelLiveCameraFrame>;
  /** Invalidates outstanding results; never returns an older camera image. */
  cancel: () => void;
};

export type DuelLiveCameraProps = {
  active: boolean;
  facing?: "back" | "front";
  wide?: boolean;
  onReadyChange: (ready: boolean) => void;
  onError?: (message: string) => void;
};

export type DuelRawCameraFrame = Pick<DuelLiveCameraFrame, "jpegBase64" | "width" | "height">;

export const DUEL_CAMERA_MIN_INTERVAL_MS = 1000;
export const DUEL_CAMERA_CAPTURE_TIMEOUT_MS = 5000;
export const DUEL_CAMERA_MAX_JPEG_BYTES = 384 * 1024;

export class DuelCameraError extends Error {
  constructor(readonly code: "not_ready" | "busy" | "throttled" | "cancelled" | "timeout" | "invalid_frame") {
    super({ not_ready: "The camera is not ready", busy: "A camera capture is already running",
      throttled: "Wait for the next camera frame", cancelled: "Camera capture was cancelled",
      timeout: "The camera did not return a fresh image", invalid_frame: "The camera image could not be used" }[code]);
    this.name = "DuelCameraError";
  }
}

/** No media is captured until capture() is explicitly called by the turn owner. */
export function createDuelCameraCapture(
  take: () => Promise<DuelRawCameraFrame>,
  now: () => number = () => performance.now(),
) {
  let ready = false, generation = 0, frameSeq = 0;
  let busy = false, lastStarted = -Infinity;
  let cancelPending: (() => void) | null = null;

  function cancel() {
    generation++;
    cancelPending?.();
    cancelPending = null;
  }

  return {
    setReady(value: boolean) {
      if (ready && !value) cancel();
      ready = value;
    },
    cancel,
    async capture(signal?: AbortSignal): Promise<DuelLiveCameraFrame> {
      if (signal?.aborted) throw new DuelCameraError("cancelled");
      if (!ready) throw new DuelCameraError("not_ready");
      if (busy) throw new DuelCameraError("busy");
      const began = now();
      if (began - lastStarted < DUEL_CAMERA_MIN_INTERVAL_MS) throw new DuelCameraError("throttled");
      const token = generation, seq = ++frameSeq;
      lastStarted = began;
      busy = true;
      let rejectWait: (reason: Error) => void = () => {};
      const interrupted = new Promise<never>((_, reject) => { rejectWait = reject; });
      const abort = () => rejectWait(new DuelCameraError("cancelled"));
      cancelPending = abort;
      signal?.addEventListener("abort", abort, { once: true });
      const timeout = setTimeout(() => rejectWait(new DuelCameraError("timeout")), DUEL_CAMERA_CAPTURE_TIMEOUT_MS);
      // Keep the mutex until the actual capture settles, even if the caller
      // cancels or times out. Native photo capture cannot be overlapped safely.
      const worker = (async () => {
        try {
          const raw = await take();
          const ended = now();
          if (!ready || token !== generation || signal?.aborted) throw new DuelCameraError("cancelled");
          const { jpegBase64, width, height } = raw;
          if (!Number.isFinite(ended) || ended < began || !Number.isInteger(width) || !Number.isInteger(height) ||
            width < 32 || height < 32 || Math.max(width, height) > 2048 || !jpegBase64.startsWith("/9j/") ||
            jpegBase64.length < 32 || jpegBase64.length > Math.ceil(DUEL_CAMERA_MAX_JPEG_BYTES / 3) * 4 ||
            !/^[A-Za-z0-9+/]+={0,2}$/.test(jpegBase64)) throw new DuelCameraError("invalid_frame");
          return { ...raw, frameSeq: seq, captureStartedMonotonicMs: began, captureEndedMonotonicMs: ended,
            capturedMonotonicMs: (began + ended) / 2, timingUncertaintyMs: (ended - began) / 2 };
        } finally { busy = false; }
      })();
      try { return await Promise.race([worker, interrupted]); }
      finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
        if (cancelPending === abort) cancelPending = null;
      }
    },
  };
}

/** Only the camera's own image cache is eligible for immediate cleanup. */
export function isDuelCameraCacheImage(uri: string, cacheDirectory: string | null): boolean {
  if (!cacheDirectory) return false;
  try {
    const file = new URL(uri), directory = new URL("Camera/", cacheDirectory);
    const path = decodeURIComponent(file.pathname), base = decodeURIComponent(directory.pathname);
    return file.protocol === "file:" && file.host === directory.host && !file.search && !file.hash &&
      path.startsWith(base) && /^[^/\\]+\.(jpg|jpeg|png)$/i.test(path.slice(base.length));
  } catch { return false; }
}
