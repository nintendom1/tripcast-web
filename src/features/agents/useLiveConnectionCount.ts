import { useEffect, useState } from "react";

// setTimeout tops out near 24.8 days (2^31 - 1 ms); a longer wait is slept in steps.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * How many of these agent connections have not ended, or undefined while the list is unknown. Ended connections stay
 * listed until removed, so the end times are compared with the clock, and the count is re-checked at the next end
 * (one timer, no polling): a connection that ends while a screen stays open stops counting.
 */
export function useLiveConnectionCount(connections: ReadonlyArray<{ endsAt: number | null }> | undefined): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  const nextEnd =
    connections?.reduce<number | null>(
      (soonest, c) => (c.endsAt !== null && c.endsAt > now && (soonest === null || c.endsAt < soonest) ? c.endsAt : soonest),
      null,
    ) ?? null;
  useEffect(() => {
    if (nextEnd === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(nextEnd - Date.now(), 0) + 50, MAX_TIMEOUT_MS));
    return () => clearTimeout(timer);
    // `now` re-arms the timer after a capped wake-up.
  }, [nextEnd, now]);
  return connections?.filter((c) => c.endsAt === null || c.endsAt > now).length;
}
