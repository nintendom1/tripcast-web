import { useEffect, useState } from "react";

// An older backend sends no freshUntil; there only a parked Traveler expires, 12 hours after parking.
const PARKED_DOT_LIFETIME_MS = 12 * 60 * 60 * 1000;

// Mirrors the server's 2-minute live window. freshUntil is server time and is compared with the device clock, so a
// fast clock would hide every live position on arrival; each value therefore also shows this long after receipt.
const RECEIPT_GRACE_MS = 2 * 60 * 1000;

/**
 * True once a Traveler position is too old to show. The server stops returning it then, but an open
 * subscription does not rerun just because time passes, so the client has to hide it on its own.
 */
export function useFreshUntil(location: { freshUntil?: number; parkedAt?: number } | null | undefined): boolean {
  const serverFreshUntil = location?.freshUntil;
  // Kept while the location is absent, so the same value coming back does not restart its grace.
  const [receipt, setReceipt] = useState<{ freshUntil: number; receivedAt: number } | null>(null);
  if (serverFreshUntil !== undefined && receipt?.freshUntil !== serverFreshUntil) {
    setReceipt({ freshUntil: serverFreshUntil, receivedAt: Date.now() });
  }
  // The last millisecond the position may show: parked positions expire on reaching 12 hours.
  const deadline =
    serverFreshUntil !== undefined
      ? Math.max(serverFreshUntil, (receipt?.receivedAt ?? Date.now()) + RECEIPT_GRACE_MS)
      : location?.parkedAt !== undefined
        ? location.parkedAt + PARKED_DOT_LIFETIME_MS - 1
        : undefined;
  const [expiredDeadline, setExpiredDeadline] = useState<number | null>(null);

  useEffect(() => {
    if (deadline === undefined) return;
    const remainingMs = deadline - Date.now() + 1;
    if (remainingMs <= 0) return;
    const timeout = setTimeout(() => setExpiredDeadline(deadline), remainingMs);
    return () => clearTimeout(timeout);
  }, [deadline]);

  return deadline !== undefined && (expiredDeadline === deadline || Date.now() > deadline);
}
