import Foundation

// Pure mapping for the native Dock (no UIKit; compiled by swiftc in the PD2N test script).
// Mirrors `src/features/hud/dockModel.ts` field for field.

struct NativeDockItemModel: Equatable {
    var id: String
    var label: String
    /// SF Symbol name.
    var symbol: String
    var badge: Int
    var pulsing: Bool
}

struct NativeDockModel: Equatable {
    var items: [NativeDockItemModel] = []
    var active: String?
    var showAdd = true
    var addLabel = "Add"
    var fanOpen = false
    var visible = false

    /// Everything except `visible`: a change here rebuilds the bar items, a `visible` change only shows or hides.
    var contentKey: NativeDockModel {
        var copy = self
        copy.visible = false
        return copy
    }

    /// Lenient decode of the JS payload: a malformed item is dropped, a missing field takes its default.
    init(dictionary: [String: Any]) {
        if let raw = dictionary["items"] as? [[String: Any]] {
            items = raw.compactMap { entry in
                guard let id = entry["id"] as? String, let symbol = entry["symbol"] as? String else { return nil }
                let badge = (entry["badge"] as? NSNumber)?.intValue ?? 0
                return NativeDockItemModel(
                    id: id,
                    label: entry["label"] as? String ?? id,
                    symbol: symbol,
                    badge: badge,
                    pulsing: (entry["pulsing"] as? NSNumber)?.boolValue ?? false
                )
            }
        }
        active = dictionary["active"] as? String
        showAdd = (dictionary["showAdd"] as? NSNumber)?.boolValue ?? true
        addLabel = dictionary["addLabel"] as? String ?? "Add"
        fanOpen = (dictionary["fanOpen"] as? NSNumber)?.boolValue ?? false
        visible = (dictionary["visible"] as? NSNumber)?.boolValue ?? false
    }

    init() {}
}

enum NativeDockBadge: Equatable {
    case count(Int)
    /// More than nine: shown as "9+", like the HTML Dock.
    case overflow
}

struct NativeDockItemDescriptor: Equatable {
    enum Kind: Equatable {
        case item(id: String)
        case add
    }

    var kind: Kind
    var label: String
    /// Preferred symbol first; the plugin falls back to the next when the system has no such symbol.
    var symbolCandidates: [String]
    var badge: NativeDockBadge?
    var pulsing: Bool
    /// Active tab, or the [+] while the fan is open.
    var selected: Bool
}

enum NativeDockMapping {
    static let addSymbol = "plus"
    static let maxBadge = 9
    /// The HTML Dock puts [+] after the third item (Journal, Missions, Chat, [+], Votes, Funds, Awards).
    static let addIndex = 3

    static func badge(for count: Int) -> NativeDockBadge? {
        if count <= 0 { return nil }
        return count > maxBadge ? .overflow : .count(count)
    }

    static func symbolCandidates(_ symbol: String, active: Bool) -> [String] {
        guard active, !symbol.hasSuffix(".fill") else { return [symbol] }
        return [symbol + ".fill", symbol]
    }

    /// Ordered bar contents. `[+]` sits at `addIndex`, or at the end when fewer items exist.
    static func descriptors(for model: NativeDockModel) -> [NativeDockItemDescriptor] {
        var out: [NativeDockItemDescriptor] = model.items.map { item in
            let isActive = model.active == item.id
            return NativeDockItemDescriptor(
                kind: .item(id: item.id),
                label: item.label,
                symbolCandidates: symbolCandidates(item.symbol, active: isActive),
                badge: badge(for: item.badge),
                pulsing: item.pulsing,
                selected: isActive
            )
        }
        if model.showAdd {
            let add = NativeDockItemDescriptor(
                kind: .add,
                label: model.addLabel,
                symbolCandidates: [addSymbol],
                badge: nil,
                pulsing: false,
                selected: model.fanOpen
            )
            out.insert(add, at: min(addIndex, out.count))
        }
        return out
    }

    /// `verticalBarEdge` ("leading"/"trailing"/nil) plus layout direction -> the dock `edge` string.
    static func edge(verticalBarEdge: String?, rightToLeft: Bool) -> String {
        switch verticalBarEdge {
        case "leading": return rightToLeft ? "right" : "left"
        case "trailing": return rightToLeft ? "left" : "right"
        default: return "bottom"
        }
    }

    /// Area the bar occupies, in the bounds of the (unshrunk) bridge view, which equals the web view's CSS space.
    /// iOS 26 gives no per-item frames and `UIToolbar.frame` spans the whole view, so this is the strip the bar
    /// lives in: `thickness` (the toolbar's intrinsic height) or the safe-area inset on that edge when larger
    /// (on the Duo the inset also covers the status strip), full length along the edge.
    static func frame(edge: String, width: Double, height: Double, insetRight: Double, insetLeft: Double,
                      insetBottom: Double, thickness: Double) -> [String: Any] {
        switch edge {
        case "right":
            let t = max(thickness, insetRight)
            return ["x": width - t, "y": 0.0, "width": t, "height": height, "edge": edge]
        case "left":
            let t = max(thickness, insetLeft)
            return ["x": 0.0, "y": 0.0, "width": t, "height": height, "edge": edge]
        default:
            let t = thickness + insetBottom
            return ["x": 0.0, "y": height - t, "width": width, "height": t, "edge": "bottom"]
        }
    }
}

/// Outcome of one `setModel` call, decided after the main-thread apply ran.
enum NativeDockAck: Equatable {
    /// Resolve with `{ applied }`: true when the toolbar visibility now equals the model's `visible`.
    case resolve(applied: Bool)
    /// Reject: there is no host to show the bar, so the web must keep its HTML Dock.
    case reject(message: String)

    static let noHostMessage = "Native Dock unavailable: no navigation controller"

    static func outcome(hostAvailable: Bool, modelVisible: Bool, toolbarVisible: Bool) -> NativeDockAck {
        guard hostAvailable else { return .reject(message: noHostMessage) }
        return .resolve(applied: toolbarVisible == modelVisible)
    }
}

/// Calls waiting for one coalesced apply: latest model wins, every call is settled exactly once.
struct NativeDockCoalescer<Call> {
    private(set) var model: NativeDockModel?
    private var calls: [Call] = []

    mutating func add(_ model: NativeDockModel, call: Call?) {
        self.model = model
        if let call { calls.append(call) }
    }

    /// Hands back the latest model and every waiting call, leaving the coalescer empty.
    mutating func drain() -> (model: NativeDockModel, calls: [Call])? {
        guard let model else { return nil }
        let out = (model: model, calls: calls)
        self.model = nil
        calls = []
        return out
    }
}
