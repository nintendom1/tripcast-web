import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        MysteryAudioPreferenceApplier.apply()
        LiveActivityController.shared.registerNotificationCategory()
        if launchOptions?[.location] != nil {
            AdaptiveLocationService.shared.bootstrapLocationRelaunch()
        }
        return true
    }

    // Foreground/background hooks live in SceneDelegate (UIScene lifecycle); the app-delegate
    // versions no longer fire. URL opens and user activities are forwarded there too.
    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
        if connectingSceneSession.role == .windowApplication {
            config.delegateClass = SceneDelegate.self
        }
        return config
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

}
