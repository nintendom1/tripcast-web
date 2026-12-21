import Capacitor
import WebKit

@objc(BridgeViewController)
class BridgeViewController: CAPBridgeViewController {
    private let displayLayoutPlugin = DisplayLayoutPlugin()
    private let nativeDockPlugin = NativeDockPlugin()

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ProvisioningProfilePlugin())
        bridge?.registerPluginInstance(AdaptiveLocationPlugin())
        bridge?.registerPluginInstance(PhotoLibraryPlugin())
        bridge?.registerPluginInstance(displayLayoutPlugin)
        bridge?.registerPluginInstance(nativeDockPlugin)
        #if DEBUG
        DispatchQueue.main.async { [nativeDockPlugin] in
            MainActor.assumeIsolated { nativeDockPlugin.applyDebugLaunchModel() }
        }
        applyDebugLogLaunchSwitch()
        #endif
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        displayLayoutPlugin.requestRefresh()
    }

    // Window size (Split View) and fold regions change during layout; the plugin coalesces and de-duplicates.
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        displayLayoutPlugin.requestRefresh()
    }

    #if DEBUG
    // Lets a Mac agent turn the Debug Log on or off with a launch environment variable (see
    // scripts/ios-logs.mjs). The scripts are fixed literals: the variable is only compared.
    // Added before the web view loads, so the flag is set before any web code reads it.
    private func applyDebugLogLaunchSwitch() {
        let source: String
        switch ProcessInfo.processInfo.environment["TRIPCAST_DEBUG_LOG"] {
        case "on":
            source = "localStorage.setItem('tripcast.debug.enabled', 'true'); window.tripcastDebugLaunchSwitch = 'on';"
        case "off":
            source = "localStorage.setItem('tripcast.debug.enabled', 'false'); window.tripcastDebugLaunchSwitch = 'off';"
        default:
            return
        }
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
    }
    #endif
}
