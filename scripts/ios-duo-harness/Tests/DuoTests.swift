import XCTest

/// Driven by key=value lines in out/params.txt (run.sh writes them): angle=<rad>, orient=portrait|left|right|upside, side, mode.
final class DuoTests: XCTestCase {
    // Parameters and notes travel through a folder the run scripts pass in as DUO_OUT (simulator-only test host).
    let dir = ProcessInfo.processInfo.environment["DUO_OUT"] ?? "/tmp/duo-out"
    func params() -> [String: String] {
        guard let d = FileManager.default.contents(atPath: dir + "/params.txt"), let s = String(data: d, encoding: .utf8) else { return [:] }
        var r: [String: String] = [:]
        for l in s.split(separator: "\n") { let p = l.split(separator: "=", maxSplits: 1).map(String.init); if p.count == 2 { r[p[0]] = p[1] } }
        return r
    }
    func note(_ s: String) {
        print("HINGE> " + s)
        let p = dir + "/notes.log"
        let line = s + "\n"
        if let h = FileHandle(forWritingAtPath: p) { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
        else { FileManager.default.createFile(atPath: p, contents: line.data(using: .utf8)) }
    }
    func orient(_ s: String) -> UIDeviceOrientation {
        switch s { case "left": return .landscapeLeft; case "right": return .landscapeRight; case "upside": return .portraitUpsideDown; default: return .portrait }
    }
    func testRead() {
        let d = XCUIDevice.shared
        note("READ hinge=\(String(describing: d.hinge?.angle)) orientation=\(d.orientation.rawValue)")
    }
    func testSet() {
        let p = params(); let d = XCUIDevice.shared
        note("SET before angle=\(String(describing: d.hinge?.angle)) orient=\(d.orientation.rawValue) params=\(p)")
        if let a = p["angle"], let v = Double(a) { d.hinge?.angle = CGFloat(v) }
        if let o = p["orient"] { d.orientation = orient(o) }
        Thread.sleep(forTimeInterval: 3)
        note("SET after angle=\(String(describing: d.hinge?.angle)) orient=\(d.orientation.rawValue)")
    }
    func testSplit() {
        let p = params(); let side = p["side"] ?? "left"
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        let app = XCUIApplication(bundleIdentifier: "com.tripcast.app")
        safari.launch(); Thread.sleep(forTimeInterval: 2)
        app.launch(); Thread.sleep(forTimeInterval: 3)
        let w = app.windows.firstMatch.frame
        note("SPLIT window frame=\(w) side=\(side)")
        let start = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: w.width/2, dy: w.height - 6))
        let endX = side == "left" ? 4.0 : w.width - 4
        let end = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: endX, dy: w.height/2))
        let mode = p["mode"] ?? "basic"
        if mode == "slow" {
            // press on home indicator, drag up slightly first (lift app card), then to the side, hold
            let up = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: w.width/2, dy: w.height - 120))
            start.press(forDuration: 0.2, thenDragTo: up, withVelocity: .slow, thenHoldForDuration: 0.5)
            up.press(forDuration: 0.3, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 1.5)
        } else if mode == "switcher" {
            let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard")
            let mid = sb.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            start.press(forDuration: 0.1, thenDragTo: mid, withVelocity: .slow, thenHoldForDuration: 1.0)
            Thread.sleep(forTimeInterval: 1.5)
            note("SWITCHER staticTexts=\(sb.staticTexts.allElementsBoundByIndex.map{$0.label}.prefix(10))")
            let card = mid.withOffset(CGVector(dx: 0, dy: 0))
            card.press(forDuration: 0.8, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 1.5)
        } else {
            start.press(forDuration: 0.5, thenDragTo: end)
        }
        Thread.sleep(forTimeInterval: 3)
        note("SPLIT done")
    }
    func testKill() {
        XCUIApplication(bundleIdentifier: "com.tripcast.app").terminate()
        XCUIApplication(bundleIdentifier: "com.apple.mobilesafari").terminate()
        note("KILL done")
    }
}
