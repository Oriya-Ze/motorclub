import { PushNotifications } from "@capacitor/push-notifications";
import { api } from "@/lib/api";

/**
 * Pushes in the iPhone app (the server's side: backend/app/services/push.py). Only the app's build imports this file.
 *
 * iOS asks the member once, ever, so the app explains first (PushPrompt) and asks only when they agree. Every start
 * registers again while allowed, since Apple may change a phone's token.
 */
const TOKEN_KEY = "motorclub_push_token";
const LATER_KEY = "motorclub_push_later";
const ASK_AGAIN_MS = 14 * 24 * 3600 * 1000;

export type PushState = "granted" | "denied" | "ask";

let listening = false;

/** Once per start, signed in or not: a tap on a push that opened the app is handed over as soon as this listens. */
export function listenForPushes(open: (link: string) => void) {
  if (listening) return;
  listening = true;
  void PushNotifications.addListener("registration", ({ value }) => {
    localStorage.setItem(TOKEN_KEY, value);
    void api.registerPushDevice(value).catch(() => undefined);
  });
  void PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
    const link = (notification.data as { link?: unknown } | undefined)?.link;
    // Only a page of ours: the server sets it, but nothing from outside should send the app elsewhere.
    open(typeof link === "string" && link.startsWith("/") && !link.startsWith("//") ? link : "/notifications");
  });
}

export async function pushState(): Promise<PushState> {
  const { receive } = await PushNotifications.checkPermissions();
  if (receive === "granted") return "granted";
  if (receive === "denied") return "denied";
  return "ask";
}

/** Signed in: register this phone again if allowed. Says whether to offer the explanation before iOS's question. */
export async function resumePushes(): Promise<{ offer: boolean }> {
  const state = await pushState();
  if (state === "granted") {
    await PushNotifications.register();
    return { offer: false };
  }
  const later = Number(localStorage.getItem(LATER_KEY) || 0);
  return { offer: state === "ask" && Date.now() - later > ASK_AGAIN_MS };
}

/** The member agreed in PushPrompt: now iOS asks. */
export async function allowPushes(): Promise<PushState> {
  const { receive } = await PushNotifications.requestPermissions();
  if (receive === "granted") {
    await PushNotifications.register();
    return "granted";
  }
  return receive === "denied" ? "denied" : "ask";
}

export function askLater() {
  localStorage.setItem(LATER_KEY, String(Date.now()));
}

/** Signing out: before the session ends, the server forgets this phone for that account. */
export async function forgetThisPhone() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return;
  try {
    await api.removePushDevice(token);
  } catch {
    // Without a connection the phone keeps hearing until the next member registers it, or Apple says it is gone.
  }
}
