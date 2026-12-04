const MIN_LOCATION_PUBLISH_INTERVAL_MS = 15_000;
const UNMOVED_LOCATION_PUBLISH_INTERVAL_MS = 30_000;

export type LastSentLocation = { lat: number; lon: number; sentAt: number } | null;

/** The marker throttle: at least 15 s between sends, 30 s when not moved. */
export function decideMarkerPublish(
  last: LastSentLocation,
  position: { lat: number; lon: number },
  now: number,
): { publish: boolean; moved: boolean; elapsedMs: number | null } {
  if (!last) return { publish: true, moved: true, elapsedMs: null };
  const elapsedMs = now - last.sentAt;
  const moved =
    Math.abs(position.lat - last.lat) > 0.0001 || Math.abs(position.lon - last.lon) > 0.0001;
  const publish =
    elapsedMs >= MIN_LOCATION_PUBLISH_INTERVAL_MS &&
    (moved || elapsedMs >= UNMOVED_LOCATION_PUBLISH_INTERVAL_MS);
  return { publish, moved, elapsedMs };
}

/** Who sends: JavaScript stands down only while adaptive native tracking is active and its publisher is ready. */
export function jsShouldSend(native: { adaptiveTrackingActive: boolean; publishingReady: boolean }): boolean {
  return !(native.adaptiveTrackingActive && native.publishingReady);
}
