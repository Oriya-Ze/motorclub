import { registerPlugin } from "@capacitor/core";
import { APP_SCHEME, SITE_URL } from "@/lib/appShell";
import { getStoredTheme } from "@/lib/theme";

/** ios/App/App/WebSignInPlugin.swift */
interface WebSignInPlugin {
  /** Opens the system's sign-in sheet; resolves with the address that ended it. Rejects with code "cancelled". */
  start(options: { url: string; scheme: string }): Promise<{ url: string }>;
}

const WebSignIn = registerPlugin<WebSignInPlugin>("WebSignIn");

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * The app's half of signing in (the website's is lib/appSignIn.ts). The code that comes back is worth nothing without
 * the verifier, which the site never sees. Null when the person closed the sheet.
 */
export async function signInOnSite(
  mode: "login" | "register",
  language: string,
): Promise<{ code: string; verifier: string } | null> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const params = new URLSearchParams({
    challenge: base64Url(new Uint8Array(digest)),
    mode,
    lang: language,
    theme: getStoredTheme() ?? "dark",
  });
  let back: string;
  try {
    back = (await WebSignIn.start({ url: `${SITE_URL}/auth/app?${params}`, scheme: APP_SCHEME })).url;
  } catch (err) {
    if ((err as { code?: string }).code === "cancelled") return null;
    throw err;
  }
  const code = new URL(back).searchParams.get("code");
  if (!code) throw new Error("app_sign_in_expired");
  return { code, verifier };
}
