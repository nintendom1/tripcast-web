import Capacitor
import OSLog
import UIKit

// MARK: - Pure mapping (no UIKit; unit-testable with swiftc)

struct DisplayLayoutRect: Equatable {
    var x: Double
    var y: Double
    var width: Double
    var height: Double
}

struct DisplayLayoutInsets: Equatable {
    var top: Double
    var right: Double
    var bottom: Double
    var left: Double
}

/// Raw inputs read from UIKit. `hingeStatus` is one of "unknown" | "closed" | "partial" | "open".
struct DisplayLayoutInputs: Equatable {
    var split = false
    var hingeStatus = "unknown"
    var hingeAngleRadians: Double?
    var foldRect: DisplayLayoutRect?
    var verticalBarEdge: String?
    var safeInsets: DisplayLayoutInsets?
    var topBarInsets: DisplayLayoutInsets?
    /// Window wider than tall. Only used to guess the fold orientation while a partial hinge has no fold rect yet.
    var windowIsLandscape = false
}

struct DisplayLayoutState: Equatable {
    var split = false
    var pose = "unknown"
    var hingeStatus = "unknown"
    var hingeAngle: Double?
    var foldRect: DisplayLayoutRect?
    var verticalBarEdge: String?
    var safeInsets: DisplayLayoutInsets?
    var topBarInsets: DisplayLayoutInsets?

    /// Pose mapping. Apple exposes no pose value, only hinge status, angle and the "division" reserved region.
    ///   status closed                         -> "closed" (outer display in use)
    ///   status open                           -> "flat"
    ///   partial, fold rect taller than wide   -> "book"   (vertical fold line, two side-by-side halves)
    ///   partial, fold rect wider than tall    -> "laptop" (horizontal fold line, halves stacked)
    ///   partial, no fold rect (yet)           -> "book" when the window is landscape, else "laptop"
    ///   partial, square rect                  -> same window-shape guess
    ///   status unknown                        -> "unknown" (hinge data truly missing)
    /// The pose is a pure function of hinge status (+ fold region), so it can never read "closed" while the
    /// status is partial/open, or "unknown" while the hinge reports a status.
    /// "tent" is never produced: the SDK does not document how the angle reads past flat, so it is not guessed.
    static func pose(status: String, foldRect: DisplayLayoutRect?, windowIsLandscape: Bool = false) -> String {
        switch status {
        case "closed": return "closed"
        case "open": return "flat"
        case "partial":
            if let rect = foldRect {
                if rect.height > rect.width { return "book" }
                if rect.width > rect.height { return "laptop" }
            }
            return windowIsLandscape ? "book" : "laptop"
        default: return "unknown"
        }
    }

    init() {}

    init(_ input: DisplayLayoutInputs) {
        split = input.split
        hingeStatus = input.hingeStatus
        // Radians -> whole degrees. For effects only: it may drift while folding, and callers must not
        // derive layout from it (use `pose` / `hingeStatus`). The settler also suppresses mid-fold churn.
        hingeAngle = input.hingeAngleRadians.map { ($0 * 180 / Double.pi).rounded() }
        foldRect = input.foldRect
        verticalBarEdge = input.verticalBarEdge
        safeInsets = input.safeInsets
        topBarInsets = input.topBarInsets
        pose = DisplayLayoutState.pose(
            status: input.hingeStatus, foldRect: input.foldRect, windowIsLandscape: input.windowIsLandscape
        )
    }

    var dictionary: [String: Any] {
        func rect(_ r: DisplayLayoutRect) -> [String: Any] {
            ["x": r.x, "y": r.y, "width": r.width, "height": r.height]
        }
        var out: [String: Any] = [
            "split": split,
            "pose": pose,
            "hingeStatus": hingeStatus,
            "hingeAngle": hingeAngle as Any? ?? NSNull(),
            "foldRect": foldRect.map(rect) as Any? ?? NSNull(),
            "verticalBarEdge": verticalBarEdge as Any? ?? NSNull()
        ]
        func insets(_ i: DisplayLayoutInsets) -> [String: Any] {
            ["top": i.top, "right": i.right, "bottom": i.bottom, "left": i.left]
        }
        out["safeInsets"] = safeInsets.map(insets) as Any? ?? NSNull()
        out["topBarInsets"] = topBarInsets.map(insets) as Any? ?? NSNull()
        return out
    }
}

// MARK: - Settling (pure; injectable clock)

/// Coalesces every layout trigger (hinge update, trait change, safe-area change, layout pass, scene resize)
/// into a single emission once triggers have been quiet for `quietPeriod`. The state is read at emission
/// time via `read`, never captured at the trigger, so a fold/rotate never publishes a mid-transition mix.
struct DisplayLayoutSettler {
    /// Quiet period before a burst of triggers is published. 200 ms was not enough in the simulator: after a
    /// fold the safe-area inset and bar edge lag the hinge update by ~0.8 s (measured), so 1.0 s covers it.
    /// Layout changes are published about a second after the fold settles, which matches the fold animation.
    static let defaultQuietPeriod: TimeInterval = 1.0

    let quietPeriod: TimeInterval
    private(set) var lastSent: DisplayLayoutState?
    private(set) var dueAt: TimeInterval?

    init(quietPeriod: TimeInterval = DisplayLayoutSettler.defaultQuietPeriod) {
        self.quietPeriod = quietPeriod
    }

    /// Records a trigger at `now`; each trigger pushes the deadline out. Returns the new deadline.
    @discardableResult
    mutating func trigger(now: TimeInterval) -> TimeInterval {
        let deadline = now + quietPeriod
        dueAt = deadline
        return deadline
    }

    /// Publishes only when the quiet period has elapsed and the state changed since the last emission.
    /// Returns the state to emit, or nil. Not due yet: leaves the deadline in place.
    mutating func settle(now: TimeInterval, read: () -> DisplayLayoutState) -> DisplayLayoutState? {
        guard let due = dueAt, now >= due else { return nil }
        return flush(read: read)
    }

    /// Settles immediately (launch, getLayout, tests).
    mutating func flush(read: () -> DisplayLayoutState) -> DisplayLayoutState? {
        dueAt = nil
        let state = read()
        guard state != lastSent else { return nil }
        lastSent = state
        return state
    }

    /// `getLayout()` answered with this state, so a following identical settle is not re-emitted.
    mutating func markSent(_ state: DisplayLayoutState) { lastSent = state }
}

// MARK: - Plugin

@objc(DisplayLayoutPlugin)
public final class DisplayLayoutPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DisplayLayoutPlugin"
    public let jsName = "DisplayLayout"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getLayout", returnType: CAPPluginReturnPromise)
    ]

    private static let log = Logger(subsystem: "com.tripcast.app.layout", category: "layout")

    private var settler = DisplayLayoutSettler()
    private var settleWork: DispatchWorkItem?
    private var hingeStatus = "unknown"
    private var hingeAngleRadians: Double?
    private var hingeInteraction: UIInteraction?
    private var observedView: UIView?

    override public func load() {
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated { self?.startObserving() }
        }
    }

    @objc func getLayout(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else { return call.resolve(DisplayLayoutState().dictionary) }
                let state = self.currentState()
                self.settler.markSent(state)
                call.resolve(state.dictionary)
            }
        }
    }

    /// Called by BridgeViewController, hinge and trait callbacks. Cheap: records a trigger and (re)arms one timer.
    /// The state is read when the timer fires after the quiet period, not here.
    @MainActor func requestRefresh() {
        let deadline = settler.trigger(now: ProcessInfo.processInfo.systemUptime)
        guard settleWork == nil else { return }
        scheduleSettle(at: deadline)
    }

    @MainActor private func scheduleSettle(at deadline: TimeInterval) {
        let work = DispatchWorkItem { [weak self] in
            MainActor.assumeIsolated { self?.settleFired() }
        }
        settleWork = work
        let delay = max(0, deadline - ProcessInfo.processInfo.systemUptime)
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    @MainActor private func settleFired() {
        settleWork = nil
        if let due = settler.dueAt, ProcessInfo.processInfo.systemUptime < due {
            scheduleSettle(at: due)  // a newer trigger pushed the deadline out
            return
        }
        emit(settler.flush { currentState() })
    }

    @MainActor private func emit(_ state: DisplayLayoutState?) {
        guard let state else { return }
        Self.log.debug("layout \(String(describing: state.dictionary), privacy: .public)")
        notifyListeners("layoutChange", data: state.dictionary)
    }

    @MainActor private func startObserving() {
        guard observedView == nil, let view = bridge?.viewController?.view else { return }
        observedView = view
        if #available(iOS 27.1, *) {
            let interaction = UIHingeInteraction { [weak self] _, update in
                guard let self else { return }
                if let hinge = update.hinge {
                    self.hingeStatus = DisplayLayoutPlugin.statusName(hinge.status)
                    self.hingeAngleRadians = Double(hinge.angle)
                } else {
                    self.hingeStatus = "unknown"
                    self.hingeAngleRadians = nil
                }
                self.requestRefresh()
            }
            view.addInteraction(interaction)
            hingeInteraction = interaction
            view.registerForTraitChanges(UITraitCollection.systemTraitsAffectingVerticalBarEdge) { [weak self] (_: UIView, _: UITraitCollection) in
                self?.requestRefresh()
            }
        }
        // Launch state: published once, immediately, and also available through getLayout().
        settleWork?.cancel()
        settleWork = nil
        emit(settler.flush { currentState() })
    }

    @available(iOS 27.1, *)
    private static func statusName(_ status: UIHinge.Status) -> String {
        switch status {
        case .closed: return "closed"
        case .partiallyOpen: return "partial"
        case .fullyOpen: return "open"
        default: return "unknown"
        }
    }

    @MainActor private func currentState() -> DisplayLayoutState {
        guard let webView = bridge?.webView, let view = bridge?.viewController?.view else {
            return DisplayLayoutState()
        }
        var input = DisplayLayoutInputs()
        if let scene = view.window?.windowScene {
            let window = scene.coordinateSpace.bounds.size
            let screen = scene.screen.bounds.size
            input.split = (screen.width - window.width) > 2 || (screen.height - window.height) > 2
            input.windowIsLandscape = window.width > window.height
        }
        let insets = (webView.superview ?? view).safeAreaInsets
        input.safeInsets = DisplayLayoutInsets(
            top: Double(insets.top), right: Double(insets.right),
            bottom: Double(insets.bottom), left: Double(insets.left)
        )
        if #available(iOS 27.1, *) {
            input.hingeStatus = hingeStatus
            input.hingeAngleRadians = hingeAngleRadians
            // Where UIKit would put a 44 pt top bar: the insets keep it clear of the status cluster.
            let bar = (webView.superview ?? view).edgeInsets(for: .bar(onEdge: UIRectEdge.top, extent: 44))
            input.topBarInsets = DisplayLayoutInsets(
                top: Double(bar.top), right: Double(bar.right),
                bottom: Double(bar.bottom), left: Double(bar.left)
            )
            if hingeStatus == "partial",
               let region = webView.reservedRegions(kind: .division).first(where: { $0.isActive }) {
                let f = region.frame
                input.foldRect = DisplayLayoutRect(
                    x: Double(f.origin.x), y: Double(f.origin.y), width: Double(f.width), height: Double(f.height)
                )
            }
            let rtl = view.effectiveUserInterfaceLayoutDirection == .rightToLeft
            switch view.traitCollection.verticalBarEdge {
            case .leading: input.verticalBarEdge = rtl ? "right" : "left"
            case .trailing: input.verticalBarEdge = rtl ? "left" : "right"
            default: input.verticalBarEdge = nil
            }
        }
        return DisplayLayoutState(input)
    }
}
