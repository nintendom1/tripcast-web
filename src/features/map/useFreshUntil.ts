import { useEffect, useState } from "react";

// An older backend sends no freshUntil; there only a parked Traveler expires, 12 hours after parking.
const PARKED_DOT_LIFETIME_MS = 12 * 60 * 60 * 1000;

/**
 * True once a Traveler position is too old to show. The server stops returning it then, but an open
 * subscription does not rerun just because time passes, so the client has to hide it on its own.
 */
export function useFreshUntil(location: { freshUntil?: number; parkedAt?: number } | null | undefined): boolean {
  // The last millisecond the position may show: parked positions expire on reaching 12 hours.
  const freshUntil =
    location?.freshUntil ??
    (location?.parkedAt !== undefined ? location.parkedAt + PARKED_DOT_LIFETIME_MS - 1 : undefined);
  const [expiredFreshUntil, setExpiredFreshUntil] = useState<number | null>(null);

  useEffect(() => {
    if (freshUntil === undefined) return;
    const remainingMs = freshUntil - Date.now() + 1;
    if (remainingMs <= 0) return;
    const timeout = setTimeout(() => setExpiredFreshUntil(freshUntil), remainingMs);
    return () => clearTimeout(timeout);
  }, [freshUntil]);

  return freshUntil !== undefined && (expiredFreshUntil === freshUntil || Date.now() > freshUntil);
}
