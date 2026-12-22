// Max gap between a gesture-driven follow drop and the app backgrounding for us
// to treat the drop as an accidental swipe-away graze and restore follow on
// resume. A swipe-up-to-background fires both well within this window.
export const FOLLOW_RESTORE_GRACE_MS = 2000;

/** How long a device fix counts as current without a newer one; after it the Traveler reads the server position again. */
export const OWN_FIX_FRESH_MS = 2 * 60_000;

/** How long a Traveler's server backfill waits for the phone's first route answer: the phone answers in about a second, and a silent one must not leave the map with neither source. */
export const ROUTE_RECORD_WAIT_MS = 5000;

// Debug-only: while the GPS Fix Overlay is on, poll a fresh fix this often so the
// sampler sees a dense stream (~5m apart at walking pace). This surfaces the
// "rejected" (red) fixes that the native 50m distanceFilter would otherwise eat
// before the sampler ever runs. Off by default; no effect when the overlay is off.
export const FIX_OVERLAY_DEBUG_POLL_MS = 4_000;
