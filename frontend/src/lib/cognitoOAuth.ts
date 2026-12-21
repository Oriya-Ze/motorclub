export type OAuthProvider = "Google" | "Apple";

export interface OAuthConfig {
  google_enabled: boolean;
  apple_enabled?: boolean;
  client_id?: string | null;
  cognito_domain?: string | null;
  region?: string | null;
}

export function oauthRedirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}

/** The provider's name in Cognito. */
const COGNITO_PROVIDER: Record<OAuthProvider, string> = { Google: "Google", Apple: "SignInWithApple" };

export function buildAuthorizeUrl(config: OAuthConfig, provider: OAuthProvider): string {
  const enabled = provider === "Apple" ? config.apple_enabled : config.google_enabled;
  if (!enabled || !config.client_id || !config.cognito_domain || !config.region) {
    throw new Error("OAuth sign-in is not configured");
  }

  const params = new URLSearchParams({
    client_id: config.client_id,
    response_type: "code",
    scope: "openid email profile",
    redirect_uri: oauthRedirectUri(),
    identity_provider: COGNITO_PROVIDER[provider],
  });

  return `https://${config.cognito_domain}.auth.${config.region}.amazoncognito.com/oauth2/authorize?${params.toString()}`;
}

const START_KEY = "motorclub_oauth_start";
const PROVIDER_KEY = "motorclub_oauth_provider";

/**
 * Cognito keeps its own sign-in cookie. If it still points at a Google or Apple user that is gone (linked to an existing
 * account a moment ago, or deleted with an account), Cognito skips the provider and hands back a code that cannot be
 * exchanged. So every such sign-in first signs out of Cognito (the provider keeps its own session, so nobody types a
 * password again), comes back to the site, and continues to the provider from there (App).
 */
export function buildCognitoLogoutUrl(config: OAuthConfig): string {
  if (!config.client_id || !config.cognito_domain || !config.region) {
    throw new Error("OAuth sign-in is not configured");
  }
  const params = new URLSearchParams({ client_id: config.client_id, logout_uri: window.location.origin });
  return `https://${config.cognito_domain}.auth.${config.region}.amazoncognito.com/logout?${params.toString()}`;
}

export function markOAuthStart(provider: OAuthProvider) {
  try {
    sessionStorage.setItem(START_KEY, String(Date.now()));
    sessionStorage.setItem(PROVIDER_KEY, provider);
  } catch {
    // storage blocked: the person lands on the site and can try again
  }
}

/** Right after coming back from the Cognito sign-out on the way to the provider (read only; see clearOAuthStart). */
export function pendingOAuthStart(): OAuthProvider | null {
  try {
    const at = Number(sessionStorage.getItem(START_KEY) || 0);
    return at > 0 && Date.now() - at < 2 * 60 * 1000 ? lastOAuthProvider() : null;
  } catch {
    return null;
  }
}

/** The provider this tab last signed in with, for messages and for trying again. */
export function lastOAuthProvider(): OAuthProvider {
  try {
    return sessionStorage.getItem(PROVIDER_KEY) === "Apple" ? "Apple" : "Google";
  } catch {
    return "Google";
  }
}

export function clearOAuthStart() {
  try {
    sessionStorage.removeItem(START_KEY);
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
