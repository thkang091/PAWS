import { useSyncExternalStore } from "react";
import type { View } from "react-native";

/**
 * The launch paw lands on the paw in the first screen's PAWS mark. This holds the two ends together:
 * the mark registers itself, and stays hidden until the launch paw has arrived. It runs once per app start.
 */
let pending = true;
let target: View | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const isLaunchPending = () => pending;

export const useLaunchPending = () => useSyncExternalStore(subscribe, isLaunchPending, isLaunchPending);

/** A ref callback: the first mark on screen during launch is where the paw lands. */
export const registerLaunchTarget = (view: View | null) => {
  if (!pending) return;
  if (view === null || target === null) target = view;
};

export const getLaunchTarget = () => target;

export const finishLaunch = () => {
  if (!pending) return;
  pending = false;
  target = null;
  listeners.forEach((listener) => listener());
};

export const resetLaunchForTests = () => {
  pending = true;
  target = null;
};
