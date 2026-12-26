import { useEffect, useRef, useState } from "react";
import type { NativeCaptureReadiness } from "../../native/nativeReadinessState";
import type { NativePublishingPhase } from "../../native/nativePublishingState";

export type TravelerDotStatus = "off" | "starting" | "live" | "trouble";

const TROUBLE_PHASES: readonly NativePublishingPhase[] = [
  "offline",
  "retrying",
  "paused",
  "storage-error",
  "sign-in-expired",
];

/** Traveler: trouble wins over starting; browser sharing has no native phases, so it is live. */
export function travelerDotStatus(input: {
  isSharing: boolean;
  phase: NativePublishingPhase;
  captureReadiness: NativeCaptureReadiness;
}): TravelerDotStatus {
  if (!input.isSharing) return "off";
  if (TROUBLE_PHASES.includes(input.phase)) return "trouble";
  if (input.captureReadiness === "starting") return "starting";
  return "live";
}

/** Followers only see a dot while a location exists, and it is always live. */
export function followerDotStatus(hasLocation: boolean): TravelerDotStatus {
  return hasLocation ? "live" : "off";
}

// Matches PublisherEmitDecision.minimumInterval in the iOS publisher: the native side never emits faster than this.
export const RIPPLE_MIN_INTERVAL_MS = 3000;

/**
 * Counts ripples. `signal` is a value that changes on a new confirmation (a native confirmed counter, or a Follower's
 * freshUntil). Any change counts, not only a rise: freshUntil drops from 12 h to 2 min when a parked Traveler moves. Everything that arrives between two renders makes one ripple, and at most one plays per
 * RIPPLE_MIN_INTERVAL_MS. The first value seen (already present at mount, or first load) never ripples, and neither
 * does an advance while `active` is false; that advance is still consumed so it cannot ripple later.
 */
export function useRippleCount(signal: number | null | undefined, active: boolean): number {
  const [count, setCount] = useState(0);
  const seenRef = useRef<number | null>(null);
  const lastRippleAtRef = useRef(Number.NEGATIVE_INFINITY);

  useEffect(() => {
    if (signal === null || signal === undefined) return;
    const seen = seenRef.current;
    seenRef.current = signal;
    if (seen === null || signal === seen || !active) return;
    const now = Date.now();
    if (now - lastRippleAtRef.current < RIPPLE_MIN_INTERVAL_MS) return;
    lastRippleAtRef.current = now;
    setCount((value) => value + 1);
  }, [signal, active]);

  return count;
}

const FALLBACK_FLAG_COLOR = "#d9532b";
const TROUBLE_GRAY = "#6b7280";

function readFlagColor(): string {
  if (typeof document === "undefined") return FALLBACK_FLAG_COLOR;
  const value = getComputedStyle(document.documentElement).getPropertyValue("--flag").trim();
  return value || FALLBACK_FLAG_COLOR;
}

/**
 * MapLibre cannot read CSS variables, so the accuracy circle needs the resolved --flag value. It is read again
 * whenever the root element's theme attributes change.
 */
export function useFlagColor(): string {
  const [color, setColor] = useState(readFlagColor);
  useEffect(() => {
    const update = () => setColor(readFlagColor());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
    return () => observer.disconnect();
  }, []);
  return color;
}

/** Accuracy circle color: Live color when working, gray in trouble, today's navy when off. */
export function accuracyCircleColor(status: TravelerDotStatus, flagColor: string): string {
  if (status === "trouble") return TROUBLE_GRAY;
  if (status === "off") return "#102a43";
  return flagColor;
}
