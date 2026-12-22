# iPhone Duo fold harness

Drives the **iPhone Duo simulator only** (never a real device): an XCUITest bundle sets the public
`XCUIDevice.shared.hinge?.angle` (radians) and the orientation, and `cap.sh` reads the
`com.tripcast.app.layout` plugin log and screenshots both displays. Needs Xcode 27.3, `xcodegen`, and
a Duo simulator with the Debug app installed (`npm run ios:run -- --sim "iPhone Duo"`).

```bash
scripts/ios-duo-harness/run.sh testSet angle=2.5 orient=left   # book pose, landscape left
scripts/ios-duo-harness/cap.sh book-left                       # log + out/shot-book-left-d1|d3.png
scripts/ios-duo-harness/run.sh testSplit side=left mode=basic  # drag by the home indicator (does not trigger Split View)
scripts/ios-duo-harness/run.sh testKill
```

The simulator is `DUO_UDID`, or the one available simulator named "iPhone Duo"; the scripts stop when
there are zero or several, or when the name contains "FMP". Output goes to `out/` and `dd/`
(git-ignored). Results and caveats: see [Testing on the iPhone Duo simulator](../../docs/ios/iphone-duo.md#testing-on-the-iphone-duo-simulator).
