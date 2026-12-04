import { useEffect, useState } from "react";
import type { NativePublishingPhase } from "../../native/nativePublishingState";

/** Lock Screen status can still be the previous session's until the new activity reports. */
export const ACTIVITY_NOTICE_DELAY_MS = 3_000;
/** Turning Live off uploads what is still queued, which usually takes about a second. */
export const SYNCING_NOTICE_DELAY_MS = 2_000;

/** Only a plain upload in progress waits; every other breadcrumb notice shows at once. */
export function breadcrumbNoticeDelayMs(phase: NativePublishingPhase, capacityReached: boolean): number {
  return phase === "syncing" && !capacityReached ? SYNCING_NOTICE_DELAY_MS : 0;
}

/** True once `active` has stayed true for `delayMs`; false as soon as it is not. */
export function useSustained(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active || delayMs <= 0) return;
    const timeout = setTimeout(() => setElapsed(true), delayMs);
    return () => {
      clearTimeout(timeout);
      setElapsed(false);
    };
  }, [active, delayMs]);
  return active && (delayMs <= 0 || elapsed);
}
