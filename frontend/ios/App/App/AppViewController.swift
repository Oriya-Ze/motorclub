import Capacitor
import UIKit

class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WebSignInPlugin())
        // Swiping from the edge goes back, as everywhere on an iPhone.
        webView?.allowsBackForwardNavigationGestures = true
    }
}
