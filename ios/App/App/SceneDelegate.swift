import UIKit
import Capacitor

/// One source of truth for "is the app in the foreground", read from the window scene.
/// Falls back to the application state only before any scene has connected.
enum SceneForeground {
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
        window?.rootViewController = BridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    // Lifecycle hooks moved from AppDelegate: those callbacks no longer fire under UIScene.
    func sceneWillEnterForeground(_ scene: UIScene) {
        // Was an empty stub in AppDelegate.applicationWillEnterForeground.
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
