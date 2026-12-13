import { useCallback, useEffect, useRef, useState } from "react";
import { createSoloFramingGuide } from "./soloFramingGuide";
import { projectSoloTrackingEvent } from "./soloTrackingGeometry";

/** One live tracker across setup, countdown, and recording. Pose selection and
 * round-phase changes do not reset it; camera geometry and lifecycle changes do. */
export function useSoloFramingGuide({ enabled, available, viewport, resetToken = "" }: {
  enabled: boolean;
  available: boolean;
  viewport: { width: number; height: number };
  resetToken?: string;
}) {
  const [guide] = useState(createSoloFramingGuide);
  const [snapshot, setSnapshot] = useState(guide.getSnapshot);
  const [trackingResetToken, setTrackingResetToken] = useState(0);
  const lastTrackingAt = useRef(0);
  const active = useRef(false);
  active.current = enabled && available;
  useEffect(() => {
    const now = performance.now();
    lastTrackingAt.current = now;
    setSnapshot(guide.reset());
    if (!available) setSnapshot(guide.update({ state: "unavailable", confidence: 0, timestampMs: now }, now));
    if (!enabled || !available) return;
    const timer = setInterval(() => {
      const receivedAt = performance.now();
      if (receivedAt - lastTrackingAt.current > 1000 && guide.getSnapshot().phase !== "unavailable") {
        setSnapshot(guide.update({ state: "lost", confidence: 0, timestampMs: receivedAt }, receivedAt));
      }
    }, 250);
    return () => clearInterval(timer);
  }, [enabled, available, viewport.width, viewport.height, resetToken, trackingResetToken, guide]);
  const receive = useCallback((event: unknown) => {
    if (!active.current) return;
    const now = performance.now();
    const observation = projectSoloTrackingEvent(event, viewport, now);
    if (!observation) return;
    lastTrackingAt.current = now;
    setSnapshot(guide.update(observation, now));
  }, [guide, viewport.width, viewport.height]);
  const reset = useCallback(() => {
    setSnapshot(guide.reset());
    setTrackingResetToken(value => value + 1);
  }, [guide]);
  return { snapshot, receive, reset, trackingResetToken };
}
