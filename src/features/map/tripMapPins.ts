import type { CheckpointMapPin } from "../../convex/tripcastApi";

/** Map pins requested per page of `listTripMapPins` (the backend's page ceiling). */
export const PIN_PAGE_SIZE = 200;

/**
 * Pins once each, in the order `listCheckpointMapPins` returns them (`happenedAt`, else `createdAt`; ties by
 * `createdAt`). Pages arrive newest-created first, and the map draws the trip path in this order.
 */
export function sortPinsByStoryTime(rows: readonly CheckpointMapPin[]): CheckpointMapPin[] {
  const byId = new Map(rows.map((row) => [row._id, row]));
  return [...byId.values()].sort((a, b) => {
    const aTime = a.happenedAt ?? a.createdAt;
    const bTime = b.happenedAt ?? b.createdAt;
    return aTime !== bTime ? aTime - bTime : a.createdAt - b.createdAt;
  });
}

export function pickLatestCheckpointCenter(
  checkpoints: CheckpointMapPin[] | undefined,
): [number, number] | null {
  if (!checkpoints?.length) return null;
  let best: CheckpointMapPin | null = null;
  let bestTs = -Infinity;
  for (const c of checkpoints) {
    if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
    const ts = c.happenedAt ?? c.createdAt;
    if (ts > bestTs) {
      best = c;
      bestTs = ts;
    }
  }
  return best ? [best.lon as number, best.lat as number] : null;
}
