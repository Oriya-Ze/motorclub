import { useQueryClient } from "@tanstack/react-query";
import { clearPendingGoogleSignup, readPendingGoogleSignup, savePendingGoogleSignup } from "@/lib/googleSignup";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError, type AuthResponse, type OAuthConfig, type User } from "@/lib/api";
import { buildCognitoLogoutUrl, markOAuthStart, type OAuthProvider } from "@/lib/cognitoOAuth";
import { clearPendingConnect } from "@/lib/signInConnect";
import { resolveAppLanguage } from "@/i18n";
import { IS_APP } from "@/lib/appShell";
import { prefetchAppData } from "@/lib/prefetch";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  /** This device holds a session, but the server could not be reached to open it. It is retried by itself. */
  unreachable: boolean;
  retrySession: () => void;
  login: (email: string, password: string, captchaToken?: string) => Promise<void>;
  loginWithProvider: (provider: OAuthProvider) => Promise<void>;
  /** The iPhone app: signs in through the website. False when the person closed the sheet. */
  loginFromApp: (mode: "login" | "register") => Promise<boolean>;
  completeOAuthLogin: (data: { code: string; redirect_uri: string }) => Promise<{ user: User | null; signupPending: boolean }>;
  completeGoogleSignup: (username: string, fullName?: string) => Promise<void>;
  setSignedInUser: (user: User) => void;
  getOAuthConfig: () => Promise<OAuthConfig>;
  register: (data: {
    email: string;
    username: string;
    full_name: string;
    password: string;
    captcha_token?: string;
  }) => Promise<AuthResponse>;
  confirmSignUp: (data: { email: string; code: string; password: string }) => Promise<void>;
  resendConfirmation: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const USER_CACHE_KEY = "motorclub_cached_user";

function readCachedUser(): User | null {
  try {
    const raw = sessionStorage.getItem(USER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function cacheUser(user: User | null) {
  if (user) sessionStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
  else sessionStorage.removeItem(USER_CACHE_KEY);
}

/** The server refused this session: signed out, suspended or deleted. A failure to answer is not a refusal. */
function sessionRefused(err: unknown): boolean {
  return err instanceof ApiError && [401, 403, 404].includes(err.status);
}

const RETRY_SECONDS = [2, 5, 10, 30];

function applyAuthResponse(res: AuthResponse, setUser: (user: User | null) => void) {
  api.applyAuthResponse(res);
  if (res.user) {
    setUser(res.user);
    cacheUser(res.user);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // The cached member counts only while this device still holds a session.
  const [user, setUser] = useState<User | null>(() => (api.getToken() ? readCachedUser() : null));
  const [loading, setLoading] = useState(() => Boolean(api.getToken()) && !user);
  const [unreachable, setUnreachable] = useState(false);
  const checkSession = useRef<() => void>(() => {});
  const queryClient = useQueryClient();

  useEffect(() => {
    const token = api.getToken();
    if (!token) {
      setUser(null);
      cacheUser(null);
      setLoading(false);
      return;
    }

    prefetchAppData(queryClient);
    let stopped = false;
    let attempt = 0;
    let timer: number | undefined;
    const check = async () => {
      window.clearTimeout(timer);
      timer = undefined;
      // Signed out while a retry was waiting: nothing left to check.
      if (!api.getToken()) return setUnreachable(false);
      try {
        const u = await api.me();
        if (stopped) return;
        setUser(u);
        cacheUser(u);
        setUnreachable(false);
      } catch (err) {
        if (stopped) return;
        if (sessionRefused(err)) {
          api.setToken(null);
          setUser(null);
          cacheUser(null);
          setUnreachable(false);
        } else {
          // No network, or the server is down or busy. The member stays signed in and the check runs again.
          setUnreachable(true);
          timer = window.setTimeout(() => void check(), RETRY_SECONDS[Math.min(attempt, RETRY_SECONDS.length - 1)] * 1000);
          attempt += 1;
        }
      } finally {
        if (!stopped) setLoading(false);
      }
    };
    checkSession.current = () => void check();
    const onOnline = () => timer !== undefined && void check();
    window.addEventListener("online", onOnline);
    void check();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [queryClient]);

  // A visitor who signs in (or a member who signs out) must not keep pages loaded for the other: likes,
  // saves and private profiles differ by viewer.
  const previousUserId = useRef(user?.id ?? null);
  useEffect(() => {
    const id = user?.id ?? null;
    if (previousUserId.current === id) return;
    previousUserId.current = id;
    void queryClient.resetQueries();
  }, [user?.id, queryClient]);

  const login = async (email: string, password: string, captchaToken?: string) => {
    const res = await api.login({
      email,
      password,
      captcha_token: captchaToken,
    });
    applyAuthResponse(res, setUser);
  };

  const getOAuthConfig = async () => api.getOAuthConfig();

  const loginWithProvider = async (provider: OAuthProvider) => {
    const config = await api.getOAuthConfig();
    // Out of Cognito's own session first; the site continues to the provider when it comes back (App).
    const logoutUrl = buildCognitoLogoutUrl(config);
    markOAuthStart(provider);
    window.location.href = logoutUrl;
  };

  const loginFromApp = async (mode: "login" | "register") => {
    if (!IS_APP) throw new Error("app only"); // and the website's build drops the rest
    const { signInOnSite } = await import("@/lib/nativeSignIn");
    const proof = await signInOnSite(mode, resolveAppLanguage());
    if (!proof) return false;
    applyAuthResponse(await api.exchangeAppSignInCode(proof), setUser);
    return true;
  };

  const completeOAuthLogin = async (data: { code: string; redirect_uri: string }) => {
    const res = await api.oauthCallback(data);
    if (res.google_signup) {
      // New to MotorClub: nothing is saved until a username is chosen and the terms accepted.
      savePendingGoogleSignup(res.google_signup);
      clearPendingConnect(); // this sign-in is new too, so it is the one waiting for an answer now
      return { user: null, signupPending: true };
    }
    clearPendingGoogleSignup();
    applyAuthResponse(res, setUser);
    return { user: res.user ?? null, signupPending: false };
  };

  const completeGoogleSignup = async (username: string, fullName?: string) => {
    const pending = readPendingGoogleSignup();
    if (!pending) throw new Error("google_signup_expired");
    const res = await api.completeGoogleSignup({
      access_token: pending.access_token,
      id_token: pending.id_token,
      refresh_token: pending.refresh_token,
      expires_in: pending.expires_in,
      username,
      full_name: fullName,
      accept_terms: true,
    });
    clearPendingGoogleSignup();
    applyAuthResponse(res, setUser);
  };

  const setSignedInUser = (next: User) => {
    setUser(next);
    cacheUser(next);
  };

  const register = async (data: { email: string; username: string; full_name: string; password: string }) => {
    return api.register(data);
  };

  const confirmSignUp = async (data: { email: string; code: string; password: string }) => {
    const res = await api.confirmSignUp(data);
    applyAuthResponse(res, setUser);
  };

  const resendConfirmation = async (email: string) => {
    await api.resendConfirmation(email);
  };

  const logout = async () => {
    if (IS_APP) {
      // The server forgets this phone for the account while the session still lets it ask. A page load right
      // after sign-out would cut that request off, so it is awaited, but never for more than 3 seconds.
      const forget = import("@/lib/pushNotifications").then((push) => push.forgetThisPhone());
      await Promise.race([forget.catch(() => undefined), new Promise((done) => window.setTimeout(done, 3000))]);
    }
    void api.logoutSession();
    setUser(null);
    cacheUser(null);
  };

  const refreshUser = async () => {
    const u = await api.me();
    setUser(u);
    cacheUser(u);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        unreachable,
        retrySession: () => checkSession.current(),
        login,
        loginWithProvider,
        loginFromApp,
        completeOAuthLogin,
        completeGoogleSignup,
        setSignedInUser,
        getOAuthConfig,
        register,
        confirmSignUp,
        resendConfirmation,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
