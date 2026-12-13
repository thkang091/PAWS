import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TargetQuad, TargetSize } from "./soloTargetGeometry";
import { createSoloTargetTracking, type TargetSeed, type TargetTrackingSnapshot } from "./soloTargetTracking";

const EMPTY: TargetTrackingSnapshot = Object.freeze({ frame: null, command: null, observation: null });

export function useSoloTargetTracking({ enabled, available, resetToken }: {
  enabled: boolean; available: boolean; resetToken: string | number;
}) {
  const [controller] = useState(createSoloTargetTracking);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const latest = useRef({ enabled, available, resetToken, generation: 0 });
  const previous = latest.current;
  const generation = previous.generation + Number(previous.enabled !== enabled || previous.available !== available || previous.resetToken !== resetToken);
  latest.current = { enabled, available, resetToken, generation };
  const committed = useRef<number | null>(null);
  const accepts = useCallback((expectedGeneration: number) => {
    const value = latest.current, active = committed.current;
    return value.enabled && value.available && active === expectedGeneration && value.generation === expectedGeneration;
  }, []);
  useEffect(() => {
    controller.reset();
    committed.current = generation;
    const timer = enabled && available ? setInterval(() => { if (accepts(generation)) controller.expire(); }, 50) : null;
    return () => {
      committed.current = null;
      if (timer !== null) clearInterval(timer);
      controller.reset();
    };
  }, [controller, accepts, enabled, available, resetToken, generation]);
  // Capture the lifecycle generation so a delayed callback from a retired camera
  // cannot poison the new frame sequence, even if resetToken later repeats.
  const receive = useCallback((event: unknown) => { if (accepts(generation)) controller.receive(event); }, [controller, accepts, generation]);
  const seed = useCallback((corners: TargetQuad, frame: TargetSize, frameId?: number): TargetSeed | null =>
    accepts(generation) ? controller.seed(corners, frame, frameId) : null, [controller, accepts, generation]);
  const clear = useCallback(() => { if (latest.current.generation === generation) controller.clear(); }, [controller, generation]);
  return { snapshot: accepts(generation) ? snapshot : EMPTY, seed, clear, receive };
}
