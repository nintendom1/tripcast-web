# iPhone Duo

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
`split`, `pose`, `hingeStatus`, `hingeAngle` (degrees), `foldRect`, `verticalBarEdge`,
`safeInsets` and `topBarInsets`; `src/features/display/displayLayout.ts` turns them into CSS variables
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

### Inline header (unfolded portrait)

The 82 pt top inset holds only the clock cluster at the right, so the brand row (y 22-58) and the ticker (y 60-82)
move into it and the header is 82 pt instead of 148. `topBarInsets` is UIKit's 44 pt top-bar region
(`UIView.LayoutRegion.bar(onEdge:extent:)`); in the simulator it reads left 16, right 144, top 26.
`<html data-topbar-inline="true">` and `--native-topbar-left/right` are set only when not
`split`, `safeInsets.top` is at least 82 and `topBarInsets.top` is below it. The CSS also requires a portrait window
at least 660 px wide (the inner screen is 669) and a pose other than book. An older native build sends no `topBarInsets` and nothing changes.
Native reports lag a fold or rotation by about 1 s, so the last settled insets are kept in localStorage with their window
size and applied at launch and on resize when the size matches exactly; the next report confirms or corrects them.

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
