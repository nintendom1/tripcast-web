import { useEffect } from "react";

import { useTripContext } from "../../providers/TripContextProvider";

// The end times (`endedAt`) of the endings this device has auto-played, newest last. Kept through sign-out and
// account switches. No earlier version of the app stored anything, so there is nothing to migrate.
const CREDITS_SEEN_KEY = "tripcast.creditsSeenEndings";
const MAX_REMEMBERED_ENDINGS = 50;

function readSeenEndings(): number[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CREDITS_SEEN_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

function markEndingSeen(endedAt: number) {
  try {
    const next = [...readSeenEndings().filter((n) => n !== endedAt), endedAt].slice(-MAX_REMEMBERED_ENDINGS);
    localStorage.setItem(CREDITS_SEEN_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable: the caller still plays them at most once per app load.
  }
}

/**
 * Renders nothing. Calls `onPlay` for an ended trip whose credits this device has not auto-played, which avoids
 * replaying credits on every load. Must be mounted inside `TripContextProvider`.
 */
export function CreditsAutoPlay({
  ready,
  endedAt,
  sharedTripId,
  onPlay,
}: {
  /** The trip is ended and nothing else holds the credits back. */
  ready: boolean;
  endedAt: number | undefined;
  /** The trip the caller's finale status was asked about (Traveler with multi-trip on). */
  sharedTripId: string | undefined;
  onPlay: () => void;
}) {
  const { role, currentTrip, serverTripStatus } = useTripContext();
  const currentTripId = role === "traveler" ? currentTrip?.tripId : undefined;

  useEffect(() => {
    // Play only once the trip is known (not loading, and never on a failed query, which could name another ending),
    // and the finale status is about that same trip. One ending plays once; a re-ended trip has a new `endedAt`.
    if (!ready || serverTripStatus !== "known" || currentTripId !== sharedTripId) return;
    const end = endedAt ?? 0;
    if (readSeenEndings().includes(end)) return;
    markEndingSeen(end);
    onPlay();
  }, [ready, serverTripStatus, currentTripId, sharedTripId, endedAt, onPlay]);

  return null;
}
