import type { OAuthProvider } from "@/lib/cognitoOAuth";

/**
 * "I already have an account", chosen after a first Google or Apple sign-in: its tokens wait here (this tab only)
 * while the person signs in to that account, and then connect the two (ConnectSignInPage).
 */
export interface PendingConnect {
  access_token: string;
  id_token: string;
  provider: OAuthProvider;
  /** Where the person was heading before all this. */
  next: string | null;
}

export const CONNECT_PATH = "/auth/connect";
const KEY = "motorclub_sign_in_connect";

export function savePendingConnect(pending: PendingConnect) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(pending));
  } catch {
    // storage blocked: the person signs in as usual, nothing is connected
  }
}

export function readPendingConnect(): PendingConnect | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) || "null") as PendingConnect | null;
    return value?.access_token && value.id_token ? value : null;
  } catch {
    return null;
  }
}

export function clearPendingConnect() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
