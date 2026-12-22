# Background location and Live Activity

The native iOS app has two mutually exclusive tracking engines. Adaptive Background GPS is the
default and is
implemented by TripCast in `AdaptiveLocationPlugin.swift` and `AdaptiveLocationService.swift`.
Turning Adaptive Background GPS off in
**Options → Account → Live Trail → Adaptive Background GPS** selects the unchanged
`@capgo/background-geolocation` integration as an in-app rollback path. Web/PWA and non-iOS
builds continue to use their existing browser or legacy behavior. The **LivePill** "LIVE / PAUSED"
toggle remains the explicit sharing control; changing engines never changes that logical Live
choice.

Adaptive tracking begins in **Precise** mode. After approximately five minutes without meaningful
movement, it enters **Power saving** while the HUD remains LIVE. Power saving stops the standard
location session and relies on a 100 m exit region and significant-location changes (plus trusted
Motion & Fitness activity while the app is running) to report movement. Promotion back to precise
starts the standard session again, removes the distance filter until a fresh precise fix arrives,
then restores normal precise settings. Calibration temporarily holds precise, high-frequency
tracking.

Automatic Core Location pausing is enabled. When iOS pauses a precise session, TripCast enters
Power saving with the last precise fix as its anchor. During high-frequency tracking, before there
is an anchor, or while still waiting for a fresh precise fix, it restarts standard updates instead.
The states and transitions are defined in `AdaptiveTrackingState.swift`.

Adaptive tracking uses the app's `location` background mode, Always authorization, and
`CLLocationManager.allowsBackgroundLocationUpdates`; it does not create a
`CLBackgroundActivitySession`. The Adaptive manager explicitly keeps
`showsBackgroundLocationIndicator` off, so normal LIVE tracking retains the TripCast Live Activity
without requesting iOS's blue background-location pill.

Accepted fixes are sampled and published by native Swift rather than depending on the WebView to
stay executable. Samples are durably queued on-device, sent to Convex in idempotent batches, and
removed only after acknowledgement. The current-location write advances only for a newer sampled
timestamp, so delayed retries cannot move the Traveler backwards. The JavaScript publisher remains
the fallback until native publishing is configured and for the Legacy tracker.

While Live is on, iOS 16.1 and later shows a Lock Screen Live Activity with the current mode, queued
sample count, and a system-updating relative timer from the last server-confirmed breadcrumb. The
configurable stale alert treats stationary and unknown Motion & Fitness states as healthy even when
the last server-confirmed breadcrumb is old. Trusted walking, running, cycling, and automotive motion
remain alertable if server confirmation stops. Core Location, authorization, storage, network, and
server failures also remain alertable while stationary, but only after the selected delay so transient
failures can recover quietly. Power Saving is quiet unless an explicit failure is active; Privacy Pause
is always quiet.
One persisted notification is sent per unresolved incident. Notifications must be allowed for the
sound alert; the Live Activity timer remains useful when alerts are denied. Open TripCast before the
Live Activity's eight-hour system lifetime expires to renew it.

The alert does not control retention: fixes stay queued through a connection outage. The queue retains at most 10,000 fixes and replaces the oldest fixes after reaching that limit.
Ordinary queued or in-flight samples are not themselves failures.

The native service persists the Live request, current adaptive mode, stationary anchor, and timing
metadata. A location-triggered iOS relaunch reconstructs that state before the Capacitor bridge is
available, and the latest event is retained until JavaScript reattaches. Explicit Live-off,
sign-out, Emergency Reset, and cloaking auto-shutoff clear all native location services and the
temporary region.

Holding the Traveler's Live pill also offers a timed **Snooze**. Snooze completely stops Core
Location and Motion capture while preserving the native publishing configuration and credentials.
Breadcrumbs that were already queued remain uploadable, but their current-location publication is
disabled; when the network is available, TripCast continues draining those queued breadcrumbs.

An existing Live Activity changes to a neutral **Live Snoozed** countdown. TripCast does not create
a replacement if Live Activities are unavailable or the user dismissed the activity. iOS may end a
Live Activity after its approximately eight-hour lifetime even when a longer system notification is
still pending. The uniquely identified local notification includes a foreground **Resume Live**
action and is replaced when the snooze is edited. If notification permission is denied, snooze still
works, but the Traveler must reopen TripCast to resume.

The snooze deadline is persisted in both the WebView and native service. TripCast resumes at the
deadline only when the app can execute: immediately while foregrounded, or when the app is next
opened or brought forward after suspension or force-quit. A Live Activity and notification are
status and reminder surfaces; they do not keep TripCast alive or guarantee background execution.
Explicit Pause, sign-out, invalid-session cleanup, and Emergency Reset clear the deadline and all
snooze notifications.

### iOS wake-up limits

iOS controls the effective region cushion, significant-change threshold, delivery timing, and
background scheduling. Treat the 100 m region as an input, not a promise that wake-up will occur at
exactly 100 m or immediately. Background App Refresh, Low Power Mode, permission precision, and
system conditions can all affect delivery.

- When TripCast is merely backgrounded or its WebView is suspended, the foreground-started native
  Core Location session, native sampler, durable queue, and native publisher continue independently
  of JavaScript.
- If iOS terminates TripCast in the background for memory or system pressure, a region exit or
  significant-location event may relaunch it because the app declares location background mode.
  The native service restores the persisted Live request and queue before the WebView loads. This
  relaunch remains an iOS scheduling opportunity, not a delivery-time guarantee.
- If the user force-quits TripCast from the app switcher, iOS intentionally suppresses reliable
  background location relaunch until the app is opened manually. The Lock Screen timer and stale
  notification are secondary clues for deciding when to do that.

### Diagnosing immediate Live Activity dismissal

The September 6, 2026 incident matched the local signed extension profile expiring at
`2026-09-06T09:51:57Z` (6:51 p.m. Korea time), while the app profile remained valid until
`2026-09-10T13:24:12Z`. The previous renewal script refreshed only the app. This evidence was
recorded before rebuilding; confirm installed-device behavior after renewal to establish recovery.

With local debug logging enabled, Copy JSON includes `gps:live-activity:profiles` on the first
native bridge connection of a process. `request`, `request-accepted`, and `lifecycle` events correlate
operation IDs, activity IDs, triggers, elapsed time since request, authorization, and app-requested
ending. Failure and dismissal events include installed profile metadata again, so the evidence
survives a short export window. Raw profiles, certificates, and device identifiers are not logged.

If profiles are valid but dismissal continues, capture device Console logs for the extension and
ActivityKit around one Retry, plus any extension crash report. `dismissed` alone does not identify
why iOS removed an activity. Do not treat request acceptance as proof that it stayed visible.

For this fix, manually check Live through five minutes with the phone locked, foreground return,
force-quit/relaunch, off/on, and snooze/resume while uploads continue. After developer verification,
add regression tests for two-profile selection, rollback, partial renewal, embedded validation,
and the paired countdown states. Review stories under `Options/SideloadProfileCountdownRow`:
`BothValid`, `ExtensionExpiringFirst`, `ExtensionExpired`, and `ExtensionInformationUnavailable`.
