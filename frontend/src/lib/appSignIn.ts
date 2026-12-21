import { IS_APP } from "@/lib/appShell";

/**
 * The website's half of signing in to the iPhone app. The app opens /auth/app in the sheet iOS keeps for signing in,
 * because Google refuses to run inside an app and the captcha needs the site's address. The person signs in as on the
 * site, and /auth/app/done hands the session to the app with a one-time code (backend: services/app_sign_in.py).
 *
 * While this is on, the session stays in this tab only, so a session the person has in Safari is neither used nor
 * replaced, and signing out of one leaves the other.
 */
export interface AppSignIn {
  challenge: string;
  language: string | null;
  theme: string | null;
}

export const APP_SIGN_IN_PATH = "/auth/app";
export const APP_SIGN_IN_DONE_PATH = "/auth/app/done";
const KEY = "motorclub_app_sign_in";

function read(): AppSignIn | null {
  if (IS_APP) return null;
  try {
    if (window.location.pathname === APP_SIGN_IN_PATH) {
      const params = new URLSearchParams(window.location.search);
      const challenge = params.get("challenge") ?? "";
      // A new sheet starts clean: nothing left from an earlier attempt in this tab.
      sessionStorage.clear();
      if (/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
        sessionStorage.setItem(
          KEY,
          JSON.stringify({ challenge, language: params.get("lang"), theme: params.get("theme") } satisfies AppSignIn),
        );
      }
    }
    return JSON.parse(sessionStorage.getItem(KEY) || "null") as AppSignIn | null;
  } catch {
    return null;
  }
}

/** Read once, before anything else looks for a session, a language or a theme. */
export const appSignIn = read();

/** Where this page keeps its session. */
export const tokenStore: Storage = appSignIn ? sessionStorage : localStorage;
