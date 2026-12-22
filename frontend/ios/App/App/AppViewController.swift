import Capacitor
import UIKit
import UserNotifications

class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WebSignInPlugin())
        // Swiping from the edge goes back, as everywhere on an iPhone.
        webView?.allowsBackForwardNavigationGestures = true
        // The tap that started the app: the push plugin is loaded by now, and keeps it until the page listens.
        if let tap = LaunchPushCatcher.shared.take(), let router = bridge?.notificationRouter {
            router.userNotificationCenter(UNUserNotificationCenter.current(), didReceive: tap, withCompletionHandler: {})
        }
    }
}
