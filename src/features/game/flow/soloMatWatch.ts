import type { SoloVideoTargetReference } from "./soloVideoVerification";
import { isValidTargetQuad, type TargetPoint, type TargetQuad, type TargetSize } from "./soloTargetGeometry";
import { reprojectTargetPoints, type TargetEvent } from "./soloTargetTracking";

/** The mat has to stay out of view this long before a round is cancelled. */
export const MAT_OUT_MS = 1500;
/** The tracker gives up just before a corner reaches the edge of the picture. */
const EDGE = 0.02;
const SEED_WAIT_MS = 600;
const MAX_STEP = 0.1;
const SAMPLE_LIMIT = 120;
/** Followed in place of the mat while the mat cannot be, to know how far the camera has turned. */
const SCENE: TargetQuad = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }];

type Seed = (corners: TargetQuad, size: TargetSize) => { id: string } | null;
type Sample = { hostTimeMs: number; corners: TargetQuad; followed: boolean; width: number; height: number };
const onScreen = (points: readonly TargetPoint[]) =>
  points.every(p => p.x >= EDGE && p.x <= 1 - EDGE && p.y >= EDGE && p.y <= 1 - EDGE);

/**
 * Estimates where the locked mat is, also when the tracker loses it. A dog on the mat hides its edges,
 * which looks the same to the tracker as a mat that left the picture, so only the position decides.
 */
export function createSoloMatWatch(seed: Seed) {
  let mat: TargetPoint[] | null = null;
  let anchor: { id: string | null; from: TargetQuad; mat: TargetPoint[]; direct: boolean; askedAt: number | null } | null = null;
  let last: { at: number; step: TargetPoint[]; dt: number } | null = null;
  let outSince: number | null = null;
  let roundSince: number | null | undefined;
  let samples: Sample[] = [];

  const follow = (event: TargetEvent) => {
    const direct = onScreen(mat!) && isValidTargetQuad(mat!);
    const from = direct ? mat!.map(p => ({ ...p })) as unknown as TargetQuad : SCENE;
    const size = { width: event.frameWidth, height: event.frameHeight };
    anchor = { id: seed(from, size)?.id ?? null, from, mat: mat!.map(p => ({ ...p })), direct, askedAt: event.hostTimeMs };
  };
  const stop = () => { mat = null; anchor = null; last = null; outSince = null; roundSince = undefined; samples = []; };

  return {
    /** Starts from the corners the player locked and the track that is already following them. */
    lock(corners: TargetQuad, seedId: string | null) {
      stop();
      mat = corners.map(p => ({ ...p }));
      anchor = { id: seedId, from: corners, mat, direct: true, askedAt: null };
    },
    stop,
    startRound() { roundSince = null; samples = []; },
    /** True once the mat has been out of view for too long during the round. */
    receive(event: TargetEvent): boolean {
      if (!mat || !anchor) return false;
      const now = event.hostTimeMs;
      anchor.askedAt ??= now;
      const ours = anchor.id !== null && event.seedId === anchor.id;
      let followed = false;
      if (ours && event.phase === "tracking" && event.corners) {
        const moved = reprojectTargetPoints(anchor.mat, anchor.from, event.corners);
        if (moved) {
          const previous = mat;
          last = { at: now, dt: last ? now - last.at : 0, step: moved.map((p, i) => ({ x: p.x - previous[i].x, y: p.y - previous[i].y })) };
          mat = moved;
          followed = anchor.direct;
          if (!anchor.direct && onScreen(mat)) follow(event);
        }
      } else if (ours && event.phase === "lost" || !ours && now - anchor.askedAt >= SEED_WAIT_MS || anchor.id === null) {
        // Carry the last movement over the lost frame, once.
        if (last && last.dt > 0) {
          const scale = Math.min(3, (now - last.at) / last.dt), step = last.step;
          const limit = (n: number) => Math.max(-MAX_STEP, Math.min(MAX_STEP, n * scale));
          mat = mat.map((p, i) => ({ x: p.x + limit(step[i].x), y: p.y + limit(step[i].y) }));
        }
        last = null;
        follow(event);
      }
      if (followed || onScreen(mat)) outSince = null; else outSince ??= now;
      if (roundSince === undefined) return false;
      roundSince ??= now;
      if (outSince === null && isValidTargetQuad(mat)) {
        samples.push({ hostTimeMs: now, corners: mat.map(p => ({ ...p })) as unknown as TargetQuad, followed,
          width: event.frameWidth, height: event.frameHeight });
        if (samples.length > SAMPLE_LIMIT) samples.shift();
      }
      return outSince !== null && now - Math.max(outSince, roundSince) >= MAT_OUT_MS;
    },
    /** Where the mat is in the recording, just before the cue. The server needs this to find the same mat. */
    reference(clock: { videoElapsedMs: number; hostTimestampMs: number }): SoloVideoTargetReference | null {
      const usable = samples.map(sample => ({ ...sample, timestampMs: clock.videoElapsedMs - (clock.hostTimestampMs - sample.hostTimeMs) }))
        .filter(sample => sample.timestampMs >= 0 && sample.timestampMs <= clock.videoElapsedMs);
      const best = usable.filter(sample => sample.followed).at(-1) ?? usable.at(-1);
      return best ? { timestampMs: best.timestampMs, polygon: best.corners, frameWidth: best.width, frameHeight: best.height } : null;
    },
  };
}
