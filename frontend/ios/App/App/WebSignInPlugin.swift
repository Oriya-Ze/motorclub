import AuthenticationServices
import Capacitor
import UIKit

/// Signs in on the website, in the sheet iOS keeps for that. Google refuses to run inside an app's own web view, and the
/// captcha needs the site's address. JavaScript side: src/lib/nativeSignIn.ts.
@objc(WebSignInPlugin)
public class WebSignInPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "WebSignInPlugin"
    public let jsName = "WebSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise)
    ]

    /// Held while the sheet is open; iOS closes the sheet if the session is released.
    private var session: ASWebAuthenticationSession?

    @objc func start(_ call: CAPPluginCall) {
        guard let address = call.getString("url"), let url = URL(string: address), url.scheme == "https",
              let scheme = call.getString("scheme") else {
            call.reject("url and scheme are required")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            guard self.session == nil else {
                call.reject("Sign-in is already open", "busy")
                return
            }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] back, error in
                DispatchQueue.main.async { self?.session = nil }
                if let back {
                    call.resolve(["url": back.absoluteString])
                } else if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
                    call.reject("Cancelled", "cancelled")
                } else {
                    call.reject(error?.localizedDescription ?? "Sign-in did not finish", "failed")
                }
            }
            session.presentationContextProvider = self
            self.session = session
            if !session.start() {
                self.session = nil
                call.reject("Could not open sign-in", "failed")
            }
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}
