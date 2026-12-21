import Capacitor
import OSLog
import UIKit

/// Native system Dock: a `UIToolbar` owned by the root `UINavigationController` (see SceneDelegate).
/// iOS lays it out for the display (vertical strip beside the status bar on the Duo, bottom elsewhere).
/// Inert until the web calls `setModel`: the toolbar stays hidden, so layout is unchanged.
/// Contract: `src/features/hud/dockModel.ts`.
@objc(NativeDockPlugin)
public final class NativeDockPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeDockPlugin"
    public let jsName = "NativeDock"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setModel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getFrame", returnType: CAPPluginReturnPromise)
    ]

    private static let log = Logger(subsystem: "com.tripcast.app.dock", category: "dock")

    private var pending = NativeDockCoalescer<CAPPluginCall>()
    private var applyScheduled = false
    private var applied: NativeDockModel?

    @objc func setModel(_ call: CAPPluginCall) {
        let model = NativeDockModel(dictionary: call.options as? [String: Any] ?? [:])
        // Settled by `applyPending` after the apply ran: resolve `{ applied }`, or reject when there is no host.
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let self else { return call.reject(NativeDockAck.noHostMessage) }
                self.enqueue(model, call: call)
            }
        }
    }

    @objc func getFrame(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                guard let frame = self?.currentFrame() else { return call.reject(NativeDockAck.noHostMessage) }
                call.resolve(frame)
            }
        }
    }

    #if DEBUG
    /// Screenshot hook: `NATIVE_DOCK_DEBUG_MODEL` holds a dockModel JSON. Never compiled into Release.
    @MainActor func applyDebugLaunchModel() {
        guard let json = ProcessInfo.processInfo.environment["NATIVE_DOCK_DEBUG_MODEL"],
              let object = try? JSONSerialization.jsonObject(with: Data(json.utf8)),
              let dictionary = object as? [String: Any] else { return }
        enqueue(NativeDockModel(dictionary: dictionary), call: nil)
    }
    #endif

    // Latest wins: rapid setModel calls collapse into one apply on the next main-queue turn.
    @MainActor private func enqueue(_ model: NativeDockModel, call: CAPPluginCall?) {
        pending.add(model, call: call)
        guard !applyScheduled else { return }
        applyScheduled = true
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated { self?.applyPending() }
        }
    }

    @MainActor private func applyPending() {
        applyScheduled = false
        guard let (model, calls) = pending.drain() else { return }
        guard let controller = bridge?.viewController, let nav = controller.navigationController else {
            Self.log.error("no navigation controller; model rejected")
            for call in calls { call.reject(NativeDockAck.noHostMessage) }
            return
        }
        let previous = applied
        applied = model
        // Rebuild items only when something other than `visible` changed (avoids flicker).
        if previous?.contentKey != model.contentKey {
            controller.setToolbarItems(buildItems(for: model), animated: false)
        }
        if previous?.visible != model.visible, nav.isToolbarHidden == model.visible {
            // Animate only once a model has been shown before, never on the very first application.
            nav.setToolbarHidden(!model.visible, animated: previous != nil)
        }
        let ack = NativeDockAck.outcome(hostAvailable: true, modelVisible: model.visible,
                                        toolbarVisible: !nav.isToolbarHidden)
        for call in calls {
            switch ack {
            case .resolve(let applied): call.resolve(["applied": applied])
            case .reject(let message): call.reject(message)
            }
        }
    }

    // MARK: - Items

    @MainActor private func buildItems(for model: NativeDockModel) -> [UIBarButtonItem] {
        var out: [UIBarButtonItem] = []
        for descriptor in NativeDockMapping.descriptors(for: model) {
            if !out.isEmpty { out.append(.flexibleSpace()) }
            out.append(makeItem(descriptor))
        }
        return out
    }

    @MainActor private func makeItem(_ descriptor: NativeDockItemDescriptor) -> UIBarButtonItem {
        let image = descriptor.symbolCandidates.lazy.compactMap { UIImage(systemName: $0) }.first
        let action = UIAction { [weak self] _ in
            switch descriptor.kind {
            case .item(let id): self?.notifyListeners("select", data: ["id": id])
            case .add: self?.notifyListeners("add", data: nil)
            }
        }
        let item: UIBarButtonItem
        if descriptor.pulsing {
            // A symbol effect needs an image view, so a pulsing item hosts a button.
            let button = UIButton(type: .system)
            button.setImage(image, for: .normal)
            button.addAction(action, for: .touchUpInside)
            if #available(iOS 17, *) {
                button.imageView?.addSymbolEffect(PulseSymbolEffect.pulse, options: SymbolEffectOptions.repeating)
            }
            item = UIBarButtonItem(customView: button)
        } else {
            item = UIBarButtonItem(image: image, primaryAction: action)
        }
        item.accessibilityLabel = descriptor.label
        if descriptor.kind == .add {
            if #available(iOS 26, *) { item.style = .prominent }
            item.isSelected = descriptor.selected
        } else if descriptor.selected {
            item.isSelected = true
        }
        if #available(iOS 26, *), let badge = descriptor.badge {
            switch badge {
            case .count(let n): item.badge = .count(n)
            case .overflow: item.badge = .string("9+")
            }
        }
        return item
    }

    // MARK: - Frame

    /// Occupied strip in the web view's CSS coordinate space (see `NativeDockMapping.frame`). Zero size while hidden; nil (rejected) with no host.
    @MainActor private func currentFrame() -> [String: Any]? {
        let hidden: [String: Any] = ["x": 0, "y": 0, "width": 0, "height": 0, "edge": "bottom"]
        guard let controller = bridge?.viewController, let nav = controller.navigationController else { return nil }
        let edge = Self.edge(of: controller.view)
        guard !nav.isToolbarHidden else { return hidden.merging(["edge": edge]) { _, new in new } }
        let view = controller.view!
        let insets = view.safeAreaInsets
        return NativeDockMapping.frame(
            edge: edge, width: Double(view.bounds.width), height: Double(view.bounds.height),
            insetRight: Double(insets.right), insetLeft: Double(insets.left), insetBottom: Double(insets.bottom),
            thickness: Double(nav.toolbar.intrinsicContentSize.height)
        )
    }

    @MainActor private static func edge(of view: UIView) -> String {
        let rtl = view.effectiveUserInterfaceLayoutDirection == .rightToLeft
        if #available(iOS 27.1, *) {
            let name: String?
            switch view.traitCollection.verticalBarEdge {
            case .leading: name = "leading"
            case .trailing: name = "trailing"
            default: name = nil
            }
            return NativeDockMapping.edge(verticalBarEdge: name, rightToLeft: rtl)
        }
        return "bottom"
    }
}
