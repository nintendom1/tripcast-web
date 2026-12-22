# iOS setup and deploy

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
> (foldable, iOS 27.1+): see [iPhone Duo](iphone-duo.md).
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
3. Confirm the [committed configuration](#ios-native-configuration) remains present after syncing.

## ⚠️ Info.plist keys are MANDATORY — missing them crashes the app

iOS **hard-terminates** the app (SIGABRT → back to the home screen) the instant it touches Core
Location without these usage strings. It is a native crash *before* any JS runs, so the React error
boundary and debug logging see nothing, and Settings → TripCast shows **no Location row** (iOS only
adds it after the first successful request). If the LIVE toggle crashes to home, this is why.

**Capture the real cause:** connect the iPhone, run the app *from Xcode* (or Window → Devices and
Simulators → device → Open Console; on the Mac, the console of a simulator is `xcrun simctl spawn <udid> log stream`), tap LIVE, and read the log — it names the missing key
explicitly ("…must contain an NSLocationWhenInUseUsageDescription key").

## iOS native configuration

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

## Native project commits

Review native diffs after Xcode or `cap sync` changes. Commit intentional project, plist, pod, or
asset updates, but not a personal `DEVELOPMENT_TEAM` value. Generated build products and user state remain ignored.

> If location is later **denied**, the app now detects `NOT_AUTHORIZED` and opens Settings once
> (via `BackgroundGeolocation.openSettings()`) so you can re-enable it — see `TripMap.tsx`
> `handleError`. This is recovery only; it does not substitute for the mandatory Info.plist keys.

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

Before deploying a change that crosses the iOS Traveler, backend, or Follower web boundaries, do the
compatibility check in [`AGENTS.md`](../../AGENTS.md#non-negotiables). Prefer additive optional fields with server defaults, and deploy compatible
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

## Regenerating the app icon and splash

The versioned sources are in `assets/`; see `assets/README.md`. To regenerate the iOS asset
catalog on the Mac:

```bash
cd tripcast-web
npm run ios:assets          # capacitor-assets generate --ios
npm run ios:run
git add assets/ ios/App/App/Assets.xcassets   # commit sources + generated icons
```

## Notes

- Web deploy is unaffected: a plain `npm run build` uses the `/tripcast-web/` GitHub Pages base;
  `build:cap` selects Capacitor mode and a relative asset base.
- Free-signing limits beyond the 7-day expiry: max 3 sideloaded apps per Apple ID, 10 app IDs
  per 7 days. Fine for one personal device.
- If iOS ever blocks background location under free signing (not expected — it is an Info.plist
  background mode, not a paid entitlement), the only fallback is a paid Developer account.
