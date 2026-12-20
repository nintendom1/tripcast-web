import UIKit
import Capacitor

/// One source of truth for scene state, read from the window scenes.
enum SceneForeground {
    /// Pure decision. Foreground = any scene not in `.background`, so a visible-but-unfocused Split View pane
    /// (`.foregroundInactive`) counts. With no scene yet, `fallback` decides.
    static func foregroundState(from states: [UIScene.ActivationState], fallback: Bool) -> Bool {
        guard !states.isEmpty else { return fallback }
        return states.contains { $0 != .background }
    }

    private static var sceneStates: [UIScene.ActivationState] {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.activationState }
    }

    /// The pane is visible, so the web layer can use native data. Includes `.foregroundInactive`.
    static var isForeground: Bool {
        foregroundState(from: sceneStates, fallback: UIApplication.shared.applicationState != .background)
    }

    /// The key scene has input focus (`.foregroundActive`). Only for things that truly need focus.
    static var isActive: Bool {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard !scenes.isEmpty else {
            return UIApplication.shared.applicationState == .active
        }
        let key = scenes.first { $0.windows.contains { $0.isKeyWindow } } ?? scenes[0]
        return key.activationState == .foregroundActive
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = Self.makeRootViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    /// The bridge view controller inside a navigation controller whose bar and toolbar stay hidden until the
    /// web sends a NativeDock model (see NativeDockPlugin). With both hidden the layout is unchanged.
    private static func makeRootViewController() -> UINavigationController {
        let nav = UINavigationController(rootViewController: BridgeViewController())
        nav.setNavigationBarHidden(true, animated: false)
        nav.setToolbarHidden(true, animated: false)
        return nav
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    // Lifecycle hooks moved from AppDelegate: those callbacks no longer fire under UIScene.
    func sceneWillEnterForeground(_ scene: UIScene) {
        // Fold/unfold goes background -> foreground without sceneDidBecomeActive (inactive until tapped).
        AdaptiveLocationService.shared.applicationWillEnterForeground()
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        MysteryAudioPreferenceApplier.apply()
        AdaptiveLocationService.shared.applicationDidBecomeActive()
    }

    func sceneWillResignActive(_ scene: UIScene) {
        // Was an empty stub in AppDelegate.applicationWillResignActive.
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        AdaptiveLocationService.shared.applicationDidEnterBackground()
    }
}

enum MysteryAudioPreferenceApplier {
    static func apply() {
        guard UserDefaults.standard.object(forKey: MysteryAudioPreference.mutedKey) != nil else {
            return
        }
        MysteryProximityService.shared.setMuted(
            UserDefaults.standard.bool(forKey: MysteryAudioPreference.mutedKey)
        )
    }
}
