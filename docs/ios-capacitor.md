# TripCast iOS (Capacitor) — Deploy & Test

Native iOS shell around the existing web app, so a Traveler can **emit GPS while the phone is
locked / in a pocket**. Built around **free Apple ID signing** (no $99/yr fee), which means the
app is **device-only** and the provisioning profile **expires every 7 days** — renew and re-deploy
it before the countdown reaches zero.

> Capacitor core, CLI, and iOS are pinned to **8.5.3**. Background location uses
> `@capgo/background-geolocation` 8.0.40. Keep those versions aligned when upgrading the native
> toolchain.
>
>
> **Toolchain.** Xcode 27.3 with the iOS 27.3 SDK and simulator runtime. Device Hub is the only
> simulator app; drive simulators with `xcrun simctl`. The primary phone is an iPhone Duo
> (foldable, iOS 27.1+): see "iPhone Duo" below.
>
> **UIScene lifecycle.** iOS 27 SDK apps must adopt UIScene. The app declares one scene
> (`UIApplicationSceneManifest` in `Info.plist`, `UIApplicationSupportsMultipleScenes = false`). `SceneDelegate.swift` creates the window
> and `BridgeViewController` in code, forwards URL opens and user activities to Capacitor's
> `SceneDelegateProxy`, and owns the foreground/background hooks
> (`sceneDidBecomeActive`/`sceneDidEnterBackground`) that tell `AdaptiveLocationService` the app
> state. `AppDelegate` keeps launch, notification-category and scene-configuration setup only.
> Foreground checks use `SceneForeground.isActive` (key scene `activationState`).
>
> The `ios/` native project is versioned. Do not run `npx cap add ios` in an existing checkout.

## Prerequisites (Mac)

- macOS with Xcode 27.3 + Command Line Tools.
- CocoaPods: `sudo gem install cocoapods` (or `brew install cocoapods`).
- A free Apple ID added in Xcode → Settings → Accounts (creates a "Personal Team").
- iPhone connected via cable, Developer Mode enabled (Settings → Privacy & Security).

## One-time setup (Mac, after `git pull`)

First create `.env.capacitor.local` (see "Pointing at prod" below), then:

```bash
cd tripcast-web
npm install
npm run ios:sync                 # build:cap → copy web assets → install/update pods
```

In Xcode (`npx cap open ios`):
1. Select the **App** target → **Signing & Capabilities**.
2. Team = your Personal Team (free Apple ID). Bundle id matches `capacitor.config.ts`
   (`com.tripcast.app`) — change if Xcode says it is taken.
3. Confirm the committed **Location updates** background mode and location usage strings remain
   present after syncing.

## Pointing at prod (required — the phone can't reach localhost)

`.env.local` holds `VITE_CONVEX_URL=http://127.0.0.1:3210` for local dev. On a phone, `127.0.0.1`
is the phone itself, so a native build with that value hangs at sign-in
("Still trying to finish this sign-in…"). The native build must target the **prod cloud**
deployment — the same one the web app uses.

Prod already exists. Its URL is the GitHub Actions **repo variable** `VITE_CONVEX_URL`, consumed by
`.github/workflows/main.yml`. The CI build sets only that one var; `VITE_CONVEX_SITE_URL` is left
unset and auto-derived from it (`mapService.ts`). So the native build just needs the same single
value — no auth env, no site URL.

### Get the prod URL

```bash
cd tripcast-web
gh variable get VITE_CONVEX_URL          # or: gh variable list
```

Or via GitHub web: repo → Settings → Secrets and variables → Actions → Variables tab →
`VITE_CONVEX_URL`.

### One-time: env file for native builds

Create `tripcast-web/.env.capacitor.local` (gitignored; loaded only by native build scripts,
and **overrides** `.env.local`, so dev keeps using localhost):

```
VITE_CONVEX_URL=<value from the GitHub variable>
DEVELOPMENT_TEAM=<your Apple Team ID>
```

Find your Team ID in Xcode: open `npx cap open ios`, select the **App** target, then check
**Signing & Capabilities** → **Team**. It is the 10-character alphanumeric code next to your
Personal Team.

If `npm run ios:run` fails with `No Account for Team`, the value in `.env.capacitor.local` does
not match an Apple ID account in Xcode. Select your **Personal Team** in Xcode, copy that Team ID
into `.env.capacitor.local`, and do not commit the `DEVELOPMENT_TEAM` line Xcode writes back into
`ios/App/App.xcodeproj/project.pbxproj`.

How it connects: Vite reads `VITE_CONVEX_URL` during `vite build --mode capacitor` and bakes the URL
into `dist/`. The `npm run ios:*` scripts build with `--mode capacitor` (which loads
`.env.capacitor.local` and sets the relative base), then `cap sync` copies `dist/` into the native
project. `npm run ios:run` also reads `DEVELOPMENT_TEAM` locally and passes it directly to
`xcodebuild`, so your personal Apple Team ID does not need to be committed to the Xcode project.
(Vite precedence: `.env.capacitor.local` > `.env.local`.)

## Routine deploy and profile renewal (Mac)

Before deploying a change that crosses the iOS Traveler, backend, or Follower web boundaries,
compare both repositories against `main`. Confirm the iOS code on `main` can still write to the
candidate backend and the Follower web code on `main` can still query and render data written by
the candidate Traveler. Prefer additive optional fields with server defaults, and deploy compatible
backend changes before installing the matching iOS build.

For ordinary web changes, one command builds, syncs, signs, and deploys:

```bash
cd tripcast-web
npm run ios:run                 # = build:cap → cap sync ios → xcodebuild → native-run
# or target a specific device:
npm run ios:run -- --target <device-id>
```

Xcode normally reuses a still-valid cached provisioning profile. An ordinary rebuild therefore
does **not** reset its lifetime to seven days. On native iOS, open Traveler options → Developer and
check **Sideload Profile** for the separate **App** and **Lock Screen activity** expirations
embedded in the installed build. Renew before the earlier expiration. The section is intentionally
absent on web, Android, and Follower views. An unavailable profile is not reported as expired.

To deliberately request a new profile and deploy it:

```bash
npm run ios:run -- --refresh-profile --target <device-id>
```

`--refresh-profile` selects the cached profiles matching exactly
`<DEVELOPMENT_TEAM>.com.tripcast.app` and
`<DEVELOPMENT_TEAM>.com.tripcast.app.TripCastLiveActivity`. It moves both out of Xcode's profile
cache during signing and restores the originals if preparation, signing, or verification fails.
Unrelated profiles are left alone. After a successful renewal, both installed profiles should
report approximately seven days remaining. Use this option near the earliest expiration rather
than on every routine build, because renewal requires Apple's provisioning service.

Before every physical-device installation, the script checks both embedded profiles, bundle IDs,
signing teams, signatures, and expiration dates. A refresh also requires that both embedded profiles
match cached replacements and extend the previous expirations. Failed verification stops installation;
backups are discarded only after both components pass. The script prints both expirations in UTC.

- `npm run ios:sync` (build + sync, no launch) if you prefer to run from Xcode.
- List devices: `npm run ios:run -- --list` or `npx cap run ios --list`.
- First launch on device: **Settings → General → VPN & Device Management** → trust your dev cert.
- If iOS asks you to trust the developer again, it usually means Xcode created or selected a new
  signing certificate. Weekly profile refreshes should not normally require repeating this step.
- If you manually retain an old profile, move it outside
  `~/Library/Developer/Xcode/UserData/Provisioning Profiles/`; Xcode tries to parse every file in
  that directory, including files renamed with a `.backup` suffix.
- On first Live Trail use, iOS prompts for location permission — choose **Allow Always** so it
  emits with the screen locked.

## Native test checklist

- [ ] `npm run build:cap` succeeds; `dist/index.html` uses `./assets/...` paths.
- [ ] `npm run ios:sync` completes with no errors (Mac).
- [ ] App launches in the iOS Simulator and the existing TripCast web app renders unchanged
      (map, sheets, auth all work — backend reached over https).
- [ ] App installs and launches on the physical iPhone via `npm run ios:run`.
- [ ] Traveler Add menu shows Photo Roulette, requests Photos access, and handles full, limited,
      denied, and empty-library states.
- [ ] Swiping local photos updates the map; photo GPS wins, and photos without GPS use the
      nearest Trail Line sample by capture time.
- [ ] Roulette restores the last photo at its absolute filtered position, keeps newer photos
      reachable, and never flashes a false empty-library state during a warm reopen.
- [ ] The timeline contains only photos since the saved content cutoff or earliest Story pin
      (and the full library only when neither exists).
- [ ] Tapping a local thumbnail opens Check In; an iCloud-only photo does not download while
      browsing and shows a **Download & use** confirmation before any network-backed request.
- [ ] Saving a selected photo queues one compressed Story image and returns to Photo Roulette.
- [ ] Traveler Developer options show both embedded profile expirations on physical iOS.
- [ ] `--refresh-profile` renews both profiles to approximately seven days and deploys them.
- [ ] `npm run validate` passes (regression guard).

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

## Adaptive background GPS emission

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

The alert does not control retention. Accepted fixes remain in the durable on-device queue during a
connection outage, retry in idempotent batches, and are removed only after backend acknowledgement.
The queue retains at most 10,000 fixes and replaces the oldest fixes after reaching that limit.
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

### ⚠️ Info.plist keys are MANDATORY — missing them crashes the app

iOS **hard-terminates** the app (SIGABRT → back to the home screen) the instant it touches Core
Location without these usage strings. It is a native crash *before* any JS runs, so the React error
boundary and debug logging see nothing, and Settings → TripCast shows **no Location row** (iOS only
adds it after the first successful request). If the LIVE toggle crashes to home, this is why.

**Capture the real cause:** connect the iPhone, run the app *from Xcode* (or Window → Devices and
Simulators → device → Open Console; on the Mac, the console of a simulator is `xcrun simctl spawn <udid> log stream`), tap LIVE, and read the log — it names the missing key
explicitly ("…must contain an NSLocationWhenInUseUsageDescription key").

### iOS native configuration

The native project already commits the plugin pod, **Location updates** background mode, and these
Info.plist entries:

```xml
<key>NSLocationWhenInUseUsageDescription</key>
<string>TripCast shows your live location on the trip map.</string>
<key>NSLocationAlwaysAndWhenInUseUsageDescription</key>
<string>TripCast keeps sharing your live location with followers while the app is in the background.</string>
<key>UIBackgroundModes</key>
<array>
  <string>location</string>
</array>
```

After dependency changes, run `npm run ios:sync` and confirm this configuration remains present.
Reinstall with `npm run ios:run`; the first LIVE tap shows the iOS prompt → choose
**Allow Always**.

### Native project commits

Review native diffs after Xcode or `cap sync` changes. Commit intentional project, plist, pod, or
asset updates, but do not commit a personal `DEVELOPMENT_TEAM` value written into
`ios/App/App.xcodeproj/project.pbxproj`. Generated build products and user state remain ignored.

> If location is later **denied**, the app now detects `NOT_AUTHORIZED` and opens Settings once
> (via `BackgroundGeolocation.openSettings()`) so you can re-enable it — see `TripMap.tsx`
> `handleError`. This is recovery only; it does not substitute for the mandatory Info.plist keys.

### On-device test (real iPhone — simulator can't truly background-lock GPS)

- [ ] Confirm Adaptive Background GPS defaults on while LIVE remains off on a fresh install.
- [ ] Tap **LIVE** on the HUD; grant **Allow Always** when prompted (Always is required for locked
      emission — "While Using" stops when backgrounded).
- [ ] Confirm Adaptive Background GPS reports **Precise** and a Follower receives updates.
- [ ] Remain stationary for five minutes; confirm **Power saving**, the green Compass inset, and
      unchanged LIVE text in Meadow and Constellation.
- [ ] Lock the phone, walk/drive, and record the observed wake distance/time. Confirm the next
      emitted event is a fresh precise fix and Followers resume receiving updates.
- [ ] In Convex, `liveTrailSamples` rows accrue while locked; a Follower session sees the latest
      permitted point via `getLatestLiveTrailSample`.
- [ ] Turn Adaptive GPS off while LIVE; confirm **Legacy** without a follower-visible stop. Turn it
      back on and confirm **Precise** with a fresh idle window.
- [ ] Remain stationary beyond the configured alert delay and confirm an old acknowledgement alone
      does not notify. Then move with delivery blocked and confirm exactly one delayed alert.
- [ ] Deny Motion & Fitness and confirm uncertain motion stays quiet unless an explicit GPS or
      publishing failure persists beyond the configured delay.
- [ ] Trigger Core Location/authorization and publishing failures while stationary. Confirm transient
      failures that recover before the delay stay quiet and sustained failures notify once.
- [ ] Stay offline while moving, confirm samples remain queued, reconnect, and verify the queue drains
      to Convex exactly once before the incident clears.
- [ ] Confirm the Lock Screen Live Activity timer resets after a server acknowledgement, and that
      Privacy Pause, LIVE off, and the alert's Off setting cancel pending notifications.
- [ ] Tap **PAUSED** with queued breadcrumbs. Confirm Keep stops acquisition and current-location
      sharing while allowing historical breadcrumbs to drain, Delete clears them, and Cancel keeps
      LIVE running.
- [ ] Exercise denied/reduced accuracy, Background App Refresh off, Low Power Mode, calibration,
      cloaking, sign-out, Emergency Reset, OS location relaunch, and normal foreground/background.
- [ ] GPS Trace shows watcher start, adaptive mode changes, callbacks, and publish acknowledgements.
      Adaptive mode entries include a transition reason such as `stationary-timeout`,
      `stationary-location`, `low-power-location`, or `region-exit`. Native publishing adds redacted
      queued, attempt, acknowledgement, retry, and queue-depth events without coordinates or tokens.

### Battery comparison

Use matched stationary runs on the same physical iPhone in Xcode Instruments: first Legacy, then
Adaptive under the same battery, radio, permission, and environment conditions. Detach the debugger
for the final observation. After Adaptive enters Power saving, verify there is no sustained
high-accuracy session and that location energy impact is materially lower than Legacy. Record the
observed movement wake distance and elapsed time rather than treating either as fixed.

### Diagnosing a locked-screen delivery stall

The iOS location indicator shows that location services are active; it does not prove that
JavaScript callbacks or Convex writes are continuing.

If the indicator remains active when TripCast should be idle, open **Traveler Options →
Developer → Kill GPS Services**. After confirmation, TripCast stops the adaptive service, the
legacy background-geolocation plugin, and the foreground browser watcher while preserving LIVE
intent and queued breadcrumbs. A map banner counts down the 30-second suppression window and can
restart GPS immediately. Otherwise normal tracking recovers automatically when the countdown ends.
Force-quit TripCast during the window when the goal is to leave all TripCast location work stopped;
the app does not terminate itself. The GPS trace records
`gps:adaptive:location-services-stopped` with the manager's background-update and indicator flags.

Before installing the first build that no longer uses `CLBackgroundActivitySession`, stop LIVE and
wait for the blue indicator to disappear. Alternatively, use **Kill GPS Services**, wait for the
indicator to disappear, and force-quit TripCast during its 30-second suppression window before
installing. If Xcode replaces an older build while that build owns an active background activity
session, iOS can orphan the old process's blue Dynamic Island assertion. The newly installed process
cannot invalidate that old assertion; restart the iPhone or uninstall the app once, then install
without reopening the old build. Subsequent Adaptive builds do not create that assertion. The
Legacy tracker may still show the blue indicator while actively sharing because its third-party
location manager controls that behavior.

1. Open Traveler Options → Developer → Dev Tools.
2. Enable Debug Logging, select **GPS Trace**, enable location redaction, and clear old logs.
   (`ios:logs -- --console --debug-log on` can do only the enabling; do the rest in Dev Tools.)
3. Start LIVE and confirm watcher-start, callback, and publish-acknowledgement entries.
4. Run detached from Xcode, lock the phone, remain stationary long enough to reproduce the stall,
   then move at least 500 m without opening TripCast or another navigation app.
5. Foreground TripCast once and immediately choose **Copy LLM Summary** before toggling LIVE.
6. Repeat under otherwise matching movement, battery, Low Power Mode, and timing conditions while
   Google Maps navigation is active.
7. Optionally repeat while attached to Xcode. If only the attached run works, record that the
   debugger masks normal suspension; it does not prove a Core Location pause.

Interpret the trace by the last stage that continues:

- An unexpected watcher-stop entry points to TripCast lifecycle cleanup.
- Continued callbacks with publish failures point to WebView, network, or Convex delivery.
- Publish acknowledgements with stale Followers point to backend freshness or read behavior.
- Missing callbacks while the watcher remains started narrows the boundary to native acquisition
  or native-to-JavaScript delivery. This black-box trace cannot distinguish those two.

Raw JSON remains available as a diagnostic attachment for deeper analysis. The LLM summary is the
recommended text artifact and is capped at 64 KiB.

## iPhone Duo

The Duo has an outer display and a folding inner display. Layout is native-reported, never guessed
from the user agent. Sizes are points (CSS px).

| State | Size | Notes |
|---|---|---|
| Outer portrait | 466×678 | status strip 84 on one side, 34 bottom |
| Outer landscape | 678×466 | same insets, rotated |
| Inner landscape | 951×669 | 82 top inset |
| Inner portrait | 669×951 | 82 top inset |
| Split View pane | about 475×669 | `split` true |

Poses: closed, flat, book, laptop (book/laptop carry a fold rectangle).

**How the layout reaches the web app.** `ios/App/App/DisplayLayoutPlugin.swift` publishes
`split`, `pose`, `hingeStatus`, `hingeAngle` (degrees), `foldRect`, `verticalBarEdge` and
`safeInsets`; `src/features/display/displayLayout.ts` turns them into CSS variables
`--native-safe-{top,right,bottom,left}` and `--fold-{left,top,width,height}`, and `data-pose`,
`data-split` (and `data-vbar-edge`) on `<html>`. Lay out from those, never from `hingeAngle`, which
drifts. The plugin logs to os_log subsystem `com.tripcast.app.layout`.

**Calm mode** (`src/features/calm/`). In Split View only, after 60 s without input (and not in
Replay, typing, a sheet or other busy flow), TripCast sets `data-calm` on `<html>` and shows a
"Calm · tap to wake" chip. It pauses skippable Convex queries (for example the journal unread count),
map animation and the display-only browser location watcher. It never touches native LIVE or uploads.
One flag, `CALM_MODE_ENABLED` in `calmMode.ts`, turns it off.

**Decision: no LIVE nudge in Split View.** With LIVE off TripCast records no route (blue dot only,
while on screen). Only LIVE records the Live Trail and keeps uploading while the phone is locked,
folded, or TripCast is in the background.

**Settled layout states only.** The plugin (`DisplayLayoutSettler`) emits one report after 1.0 s
without a change. The safe-area inset and bar edge lag the hinge update by about 0.8 s in the
simulator, so a shorter wait reported a stale first state. Pose is never `closed`/`unknown` while the
hinge reports a status; a partial hinge without a fold rect is mapped to book/laptop by window shape.

**Split View foreground rule.** "Foreground" means any scene that is not in the background, so a
visible but unfocused Split View pane still counts: native location data, the trail snapshot and
arrival events keep reaching the web app. Native recording and upload were never affected.

### Dock and sheets

| Rule | Detail |
|---|---|
| Insets | The Dock honours `--safe-left/right/bottom` plus an 8 px gutter, so the status strip never covers it. |
| Labels | Shown only when they fit: Follower from 300 px of content width, Traveler (six items with [+]) from 435 px. Otherwise icon-only with accessible names. |
| Sheets | Bottom sheets, Dock-scoped panes and their backdrops stop above the Dock and below the TopBar (`--dock-height`, `--dock-clearance`, `--topbar-height`, `--sheet-top-reserve`). |
| May cover the Dock | Full-screen layers: Story viewer, Replay, credits, sign-in, Photo Roulette, placement mode. ConfirmModal-style blocking confirmations intentionally still cover it. |

Known trade-off: in outer landscape (678×466) with a long sheet open only about a quarter of the map
stays visible.

### Native Dock

| Item | Detail |
|---|---|
| Used when | iOS shell, the `NativeDock` plugin is present, `verticalBarEdge` is set, and the window is at least 600 CSS px tall (`NATIVE_DOCK_MIN_HEIGHT`). |
| What it is | A `UIToolbar` in a hidden-by-default `UINavigationController` (`SceneDelegate`). Icon-only; badges from iOS 26; inert until the web app sends a model with `setModel`. |
| Switch | `NATIVE_DOCK_ENABLED` in `src/features/hud/nativeDockFlag.ts`; per device `localStorage["tripcast.nativeDock"] = "off"`. |
| Fallback | Any plugin failure switches to the HTML Dock for the rest of the session; the HTML Dock stays until the first `setModel` resolves, so there is no gap. |
| Outer landscape | Uses the HTML Dock: the window is 466 pt tall, below 600, and the native bar there shows only 4 items plus an overflow button. |
| Screenshots | DEBUG builds only: launch env `NATIVE_DOCK_DEBUG_MODEL` holds a dock model JSON. Never compiled into Release. |

While it is active `<html data-native-dock="true">` drops the Dock term of `--dock-clearance`.

### Fold poses

| Pose | Layout |
|---|---|
| Book (fold vertical) | Map spans the screen and may cross the fold; TopBar content, Dock, panes, sheets and toasts sit in the right half. |
| Laptop (fold horizontal) | Map in the top segment, ending at `--fold-top`; Dock, sheets and bottom toasts in the bottom segment. |

Rules live in `src/features/display/foldPoses.css`, all scoped under `html[data-pose="book"|"laptop"]`;
other poses are unchanged. Components carry `data-fold-segment` hooks (`sheet-bottom`, `sheet-top`,
`sheet-side`, `toast-map`, `toast-agent`, `poi`, `replay-hud`, `diagnostics`, `dialog`, `dialog-frame`).
If the pose is set but the fold rect is missing, a 40 px band at the viewport middle is used. Dev
only: `?foldBand=1` (or `data-fold-band` on `<html>`) paints the fold band. Not segmented: the Intro,
the Follower tour and credits takeovers, the FanMenu backdrop, and in-flow error cards.

### Testing on the iPhone Duo simulator

```bash
xcrun simctl list devicetypes | grep -i duo                       # device type "iPhone Duo"
xcrun simctl create "iPhone Duo" com.apple.CoreSimulator.SimDeviceType.iPhone-Duo com.apple.CoreSimulator.SimRuntime.iOS-27-3
xcrun simctl boot <udid>                                          # or: npm run ios:run -- --sim "iPhone Duo"
xcrun simctl spawn <udid> log show --last 10s --style compact --info --debug \
  --predicate 'subsystem == "com.tripcast.app.layout"'            # plugin log
```

- Rotate from Device Hub: Controls → Rotate Left / Rotate Right (works in the background).
- Screenshots: `xcrun simctl io <udid> screenshot --display=1 out.png` is the outer screen and
  `--display=3` the inner screen. Display 0 is invalid; display 2 is TVOut and hangs. A screenshot of the
  inactive display is black.
- Fold poses come from the public `XCUIDevice.shared.hinge?.angle` (radians). About 2.0 or less stays
  closed on the outer display; 2.5 gives book on the inner display; 3.14 gives flat/open. The plugin
  reports degrees and the angle may drift. `scripts/ios-duo-harness/` automates this (simulator only).
- Split View could NOT be driven by XCUITest (3 attempts failed). Drag the app by the home indicator to
  one side on the inner display (Apple Tech Talk 111461), or use the real device.
- The simulator only approximates fold and Split View behaviour; confirm on the device.

### Duo test matrix (owner's manual pass)

Rows: closed portrait, closed landscape, open portrait, open landscape, book, laptop, Split View left,
Split View right, picture-in-picture above. For each, repeat with a sheet open, the keyboard open,
Replay running, and LIVE on. Look for:

- [ ] The Dock is fully uncovered and tappable.
- [ ] Nothing sits under the status strip, the 82 pt inner top inset, or the fold.
- [ ] The map, sheet and keyboard resize without a jump when the pose or orientation changes.
- [ ] Split View: calm chip appears after 60 s idle and wakes on tap; Replay and typing never calm.
- [ ] LIVE on, 15+ minutes with the screen locked or folded: the Live Trail keeps uploading
      (`liveTrailSamples` rows accrue in Convex).

Real Duo only (the simulator cannot show these):

- [ ] Locked screen, upload 15+ minutes with LIVE on.
- [ ] Split View with another app on each side (left and right).
- [ ] Status bar and home indicator with the native bar present.
- [ ] Keyboard in the 669-tall pane.
- [ ] Rotation in every state above.
- [ ] Push and picker presentation (they stay inside the layout).
- [ ] Pulsing native Dock item with VoiceOver.
- [ ] Native Dock tap feel and the 38 pt hit size.
- [ ] Outer landscape falls back to the HTML Dock.

## Regenerating the app icon and splash

The versioned sources are in `assets/`; see `assets/README.md`. To regenerate the iOS asset
catalog on the Mac:

```bash
cd tripcast-web
npm run ios:assets          # capacitor-assets generate --ios
npm run ios:run
git add assets/ ios/App/App/Assets.xcassets   # commit sources + generated icons
```

## Reading device logs from the Mac

```bash
npm run ios:logs                          # the app's Debug Log, newest origin, one line per entry
npm run ios:logs -- --errors --since 60   # warn/error from the last hour; also --grep <text>, --json
npm run ios:logs -- --console             # RESTARTS the app and streams its console until Ctrl-C
npm run ios:logs -- --console --seconds 60   # the same, stops by itself and exits 0
npm run ios:logs -- --console --seconds 5 --debug-log on   # or off; restarts and sets the Debug Log switch
```

Needs a development-signed build (`npm run ios:run`) and a paired iPhone on cable or the same network;
use `--device <id>` when several are connected. The whole local-storage database (including the
sign-in token) is copied to a temp directory during the run and deleted on exit; only `tripcast.debug.*`
keys are read from it. Server errors are read with `npx convex logs --prod` in `tripcast-backend`
(owner approval needed).

### Agent device check

Install the current branch on the plugged-in iPhone and check it, from `tripcast-web`:

```bash
xcrun devicectl list devices                   # phone must be "connected" or "available (paired)"
npm run ios:run -- --target <device-id>        # Identifier column or hardware UDID
npm run ios:logs -- --console --seconds 60     # restarts the app, streams for 60 s
npm run ios:logs -- --errors --since 10        # warn/error from the last 10 minutes
```

Add `--device <device-id>` to the `ios:logs` lines when several devices are listed. An agent cannot
tap the UI or unlock the phone: ask the owner to unlock it and to do any interaction under test.
With Dev Tools logging off, the Debug Log records only errors, so an empty result proves little.
Turn it on without tapping: `npm run ios:logs -- --console --seconds 60 --debug-log on`, and run
again with `off` afterwards (the setting persists). Both restart the app and log `debug:launch-switch`.
This is local only (Mac to a paired device) and works only on a Debug build of the app.

## Notes

- Web deploy is unaffected: a plain `npm run build` uses the `/tripcast-web/` GitHub Pages base;
  `build:cap` selects Capacitor mode and a relative asset base.
- Free-signing limits: app expires after 7 days, max 3 sideloaded apps per Apple ID, 10 app IDs
  per 7 days. Fine for one personal device.
- If iOS ever blocks background location under free signing (not expected — it is an Info.plist
  background mode, not a paid entitlement), the only fallback is a paid Developer account.
