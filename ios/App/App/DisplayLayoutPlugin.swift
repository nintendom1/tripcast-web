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
}

struct DisplayLayoutState: Equatable {
    var split = false
    var pose = "unknown"
    var hingeStatus = "unknown"
    var hingeAngle: Double?
    var foldRect: DisplayLayoutRect?
    var verticalBarEdge: String?
    var safeInsets: DisplayLayoutInsets?

    /// Pose mapping. Apple exposes no pose value, only hinge status, angle and the "division" reserved region.
    ///   status closed                         -> "closed" (outer display in use)
    ///   status open                           -> "flat"
    ///   partial, fold rect taller than wide   -> "book"   (vertical fold line, two side-by-side halves)
    ///   partial, fold rect wider than tall    -> "laptop" (horizontal fold line, halves stacked)
    ///   partial, no fold rect or square rect  -> "unknown"
    ///   status unknown                        -> "unknown"
    /// "tent" is never produced: the SDK does not document how the angle reads past flat, so it is not guessed.
    static func pose(status: String, foldRect: DisplayLayoutRect?) -> String {
        switch status {
        case "closed": return "closed"
        case "open": return "flat"
        case "partial":
            guard let rect = foldRect else { return "unknown" }
            if rect.height > rect.width { return "book" }
            if rect.width > rect.height { return "laptop" }
            return "unknown"
        default: return "unknown"
        }
    }

    init() {}

    init(_ input: DisplayLayoutInputs) {
        split = input.split
        hingeStatus = input.hingeStatus
        // Radians -> whole degrees, so a fold animation does not emit one event per fraction of a degree.
        hingeAngle = input.hingeAngleRadians.map { ($0 * 180 / Double.pi).rounded() }
        foldRect = input.foldRect
        verticalBarEdge = input.verticalBarEdge
        safeInsets = input.safeInsets
        pose = DisplayLayoutState.pose(status: input.hingeStatus, foldRect: input.foldRect)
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
        if let i = safeInsets {
            out["safeInsets"] = ["top": i.top, "right": i.right, "bottom": i.bottom, "left": i.left]
        } else {
            out["safeInsets"] = NSNull()
        }
        return out
    }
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

    private var lastSent: DisplayLayoutState?
    private var refreshScheduled = false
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
                self.lastSent = state
                call.resolve(state.dictionary)
            }
        }
    }

    /// Called by BridgeViewController on safe-area and layout changes. Coalesced to once per run-loop turn.
    @MainActor func requestRefresh() {
        guard !refreshScheduled else { return }
        refreshScheduled = true
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.refreshScheduled = false
                let state = self.currentState()
                guard state != self.lastSent else { return }
                self.lastSent = state
                Self.log.debug("layout \(String(describing: state.dictionary), privacy: .public)")
                self.notifyListeners("layoutChange", data: state.dictionary)
            }
        }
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
        requestRefresh()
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
        }
        let insets = (webView.superview ?? view).safeAreaInsets
        input.safeInsets = DisplayLayoutInsets(
            top: Double(insets.top), right: Double(insets.right),
            bottom: Double(insets.bottom), left: Double(insets.left)
        )
        if #available(iOS 27.1, *) {
            input.hingeStatus = hingeStatus
            input.hingeAngleRadians = hingeAngleRadians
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
