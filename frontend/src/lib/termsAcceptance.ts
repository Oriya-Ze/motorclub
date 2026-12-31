/** The app asks for the terms before signing in or joining (App Store rule 1.2). The device remembers the version it
 * agreed to: a new date in the terms of use asks again. */
export const TERMS_VERSION = "2026-12-30";
const KEY = "motorclub_terms_accepted";

export function termsAccepted(): boolean {
  try {
    return localStorage.getItem(KEY) === TERMS_VERSION;
  } catch {
    return false;
  }
}

export function setTermsAccepted(accepted: boolean): void {
  try {
    if (accepted) localStorage.setItem(KEY, TERMS_VERSION);
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the box is simply asked again next time.
  }
}
