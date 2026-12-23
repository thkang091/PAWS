import { useSyncExternalStore } from "react";

/**
 * Silver the server just paid for finished care, held only while it is on screen. Routines finished close together
 * (Mark all done) add up in one moment instead of queueing.
 */
export type CareSilver = { amount: number; beat: number };

export const CARE_SILVER_MS = 1800;

let current: CareSilver | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const showCareSilver = (amount: number) => {
  if (!(amount > 0)) return;
  current = { amount: (current?.amount ?? 0) + amount, beat: (current?.beat ?? 0) + 1 };
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    current = null;
    emit();
  }, CARE_SILVER_MS);
  emit();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getCareSilver = () => current;
export const useCareSilver = () => useSyncExternalStore(subscribe, getCareSilver, getCareSilver);
