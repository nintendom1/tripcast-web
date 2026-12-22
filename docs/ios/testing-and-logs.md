# iOS testing and logs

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

## On-device test (real iPhone — simulator can't truly background-lock GPS)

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

## Battery comparison

Use matched stationary runs on the same physical iPhone in Xcode Instruments: first Legacy, then
Adaptive under the same battery, radio, permission, and environment conditions. Detach the debugger
for the final observation. After Adaptive enters Power saving, verify there is no sustained
high-accuracy session and that location energy impact is materially lower than Legacy. Record the
observed movement wake distance and elapsed time rather than treating either as fixed.

## Diagnosing a locked-screen delivery stall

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
