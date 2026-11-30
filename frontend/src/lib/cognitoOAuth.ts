export interface OAuthConfig {
  google_enabled: boolean;
  client_id?: string | null;
  cognito_domain?: string | null;
  region?: string | null;
}

export function oauthRedirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}

export function buildGoogleAuthorizeUrl(config: OAuthConfig): string {
  if (!config.google_enabled || !config.client_id || !config.cognito_domain || !config.region) {
    throw new Error("Google sign-in is not configured");
  }

  const params = new URLSearchParams({
    client_id: config.client_id,
    response_type: "code",
    scope: "openid email profile",
    redirect_uri: oauthRedirectUri(),
    identity_provider: "Google",
  });

  return `https://${config.cognito_domain}.auth.${config.region}.amazoncognito.com/oauth2/authorize?${params.toString()}`;
}

const GOOGLE_START_KEY = "motorclub_google_start";

/**
 * Cognito keeps its own sign-in cookie. If it still points at a Google user that is gone (linked to an existing
 * account a moment ago, or deleted with an account), Cognito skips Google and hands back a code that cannot be
 * exchanged. So every Google sign-in first signs out of Cognito (Google keeps its own session, so nobody types a
 * password again), comes back to the site, and continues to Google from there (continuePendingGoogleStart).
 */
export function buildCognitoLogoutUrl(config: OAuthConfig): string {
  if (!config.google_enabled || !config.client_id || !config.cognito_domain || !config.region) {
    throw new Error("Google sign-in is not configured");
  }
  const params = new URLSearchParams({ client_id: config.client_id, logout_uri: window.location.origin });
  return `https://${config.cognito_domain}.auth.${config.region}.amazoncognito.com/logout?${params.toString()}`;
}

export function markGoogleStart() {
  try {
    sessionStorage.setItem(GOOGLE_START_KEY, String(Date.now()));
  } catch {
    // storage blocked: the sign-in goes straight to Google instead
  }
}

/** Right after coming back from the Cognito sign-out on the way to Google (read only; see clearGoogleStart). */
export function pendingGoogleStart(): boolean {
  try {
    const at = Number(sessionStorage.getItem(GOOGLE_START_KEY) || 0);
    return at > 0 && Date.now() - at < 2 * 60 * 1000;
  } catch {
    return false;
  }
}

export function clearGoogleStart() {
  try {
    sessionStorage.removeItem(GOOGLE_START_KEY);
  } catch {
    // nothing to clear
  }
}

const USED_CODE_KEY = "motorclub_oauth_used_code";

/** A sign-in code works once. Going back to the callback page must not send it again. */
export function claimOAuthCode(code: string): boolean {
  try {
    if (sessionStorage.getItem(USED_CODE_KEY) === code) return false;
    sessionStorage.setItem(USED_CODE_KEY, code);
  } catch {
    // storage blocked: send it once anyway
  }
  return true;
}
