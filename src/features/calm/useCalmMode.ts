import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { isBusy } from "../agents/useIsBusy";
import {
  addCalmBlock,
  CALM_MODE_ENABLED,
  computeCalm,
  hasCalmBlock,
  isCalmNow,
  isTypingFocused,
  publishCalm,
  setWakeHandler,
  subscribeCalm,
} from "./calmMode";

const INPUT_EVENTS = ["pointerdown", "pointermove", "touchstart", "touchmove", "keydown", "wheel"] as const;
const POLL_MS = 1000;

/**
 * Driver: mount ONCE at the app root with `useDisplayLayout().split`. Publishes `calm` (and `data-calm` on <html>).
 * Replay, placement, sheets/dialogs and busy flows are blocked through `isBusy()`; typing through focus; anything
 * else through `useCalmBlock`. Never touches location sharing or uploads.
 */
export function useCalmMode(split: boolean, enabled: boolean = CALM_MODE_ENABLED): boolean {
  useEffect(() => {
    if (!enabled || !split) {
      publishCalm(false);
      return;
    }
    let lastInputAt = Date.now();
    const evaluate = () => {
      publishCalm(
        computeCalm(
          {
            split,
            visible: document.visibilityState !== "hidden",
            blocked: hasCalmBlock() || isTypingFocused() || isBusy(),
            lastInputAt,
            now: Date.now(),
          },
          enabled,
        ),
      );
    };
    const onInput = () => {
      lastInputAt = Date.now();
      if (isCalmNow()) evaluate();
    };
    for (const type of INPUT_EVENTS) window.addEventListener(type, onInput, { capture: true, passive: true });
    document.addEventListener("visibilitychange", evaluate);
    setWakeHandler(onInput);
    const timer = setInterval(evaluate, POLL_MS);
    return () => {
      for (const type of INPUT_EVENTS) window.removeEventListener(type, onInput, { capture: true });
      document.removeEventListener("visibilitychange", evaluate);
      setWakeHandler(null);
      clearInterval(timer);
      publishCalm(false);
    };
  }, [split, enabled]);
  return useIsCalm();
}

/** Read `calm` anywhere. Always false with the flag off or outside Split View. */
export function useIsCalm(): boolean {
  return useSyncExternalStore(subscribeCalm, isCalmNow, () => false);
}

/** While `active`, calm will not start (and ends if it had). Use for flows `isBusy()` does not know. */
export function useCalmBlock(reason: string, active: boolean): void {
  useLayoutEffect(() => {
    if (!active) return;
    return addCalmBlock(reason);
  }, [reason, active]);
}

/**
 * For a query paused with "skip" while calm: keeps the last real value until the resumed query returns, so a badge
 * never flashes empty on wake.
 */
export function useHeldWhileCalm<T>(value: T | undefined, calm: boolean): T | undefined {
  const held = useRef<T | undefined>(undefined);
  const stale = useRef(false);
  if (calm) stale.current = true;
  if (value !== undefined) {
    held.current = value;
    stale.current = false;
    return value;
  }
  return stale.current ? held.current : undefined;
}
