import Capacitor
import WebKit

@objc(BridgeViewController)
class BridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ProvisioningProfilePlugin())
        bridge?.registerPluginInstance(AdaptiveLocationPlugin())
        bridge?.registerPluginInstance(PhotoLibraryPlugin())
        #if DEBUG
        applyDebugLogLaunchSwitch()
        #endif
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
