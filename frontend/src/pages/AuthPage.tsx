import { Check, Eye, EyeOff, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import ConfirmPasswordField from "@/components/ConfirmPasswordField";
import TurnstileWidget from "@/components/TurnstileWidget";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { clearPendingConnect, CONNECT_PATH, readPendingConnect } from "@/lib/signInConnect";
import type { OAuthProvider } from "@/lib/cognitoOAuth";
import { useAuth } from "@/contexts/AuthContext";
import { authIntent, rememberAuthNext, safeInternalNext } from "@/lib/authNext";
import { useDebouncedUsernameCheck } from "@/hooks/useDebouncedUsernameCheck";
import { useAuthFormDraft } from "@/lib/authDraft";
import {
  validateConfirmForm,
  validateFullName,
  validateLoginForm,
  validateRegisterForm,
  validateUsername,
} from "@/lib/authValidation";
import { api, ApiError, type OAuthConfig } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CODE_DIGITS, digitsOnly } from "@/lib/numericInput";

const EMAIL_NOT_VERIFIED = "Email not verified. Enter the confirmation code sent to your email.";

export default function AuthPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, login, register, confirmSignUp, resendConfirmation, loginWithProvider } = useAuth();
  const { form, mode, setMode, setForm, resetDraft, restoreFromStorage } = useAuthFormDraft();
  // The password is never stored with the draft. If the page reloads while waiting for the
  // emailed code, ask for it again so confirming can still sign the member in.
  const [askPasswordOnConfirm] = useState(() => form.mode === "confirm" && !form.password);
  const [showPassword, setShowPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  // Sign-up is two short steps: email and password, then name, username and terms.
  const [registerStep, setRegisterStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<OAuthProvider | null>(null);
  const [oauthConfig, setOauthConfig] = useState<OAuthConfig | null>(null);
  const [oauthConfigLoading, setOauthConfigLoading] = useState(true);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  const turnstileEnabled = Boolean(oauthConfig?.turnstile_enabled && oauthConfig.turnstile_site_key);
  // The captcha guards sign-up and login only; confirming the emailed code has no captcha widget.
  const captchaNeeded = turnstileEnabled && mode !== "confirm";
  // The captcha sits on the last step of sign-up, next to the button that sends the form.
  const captchaShown = captchaNeeded && !(mode === "register" && registerStep === 1);
  const captchaReady = !captchaShown || Boolean(captchaToken);
  const { status: usernameStatus } = useDebouncedUsernameCheck(
    form.username,
    mode === "register",
    form.email,
  );

  const resetCaptcha = useCallback(() => {
    setCaptchaToken(null);
    setCaptchaResetKey((k) => k + 1);
  }, []);

  const nextPath = safeInternalNext(searchParams.get("next"));
  // "I already have an account" after a first Google or Apple sign-in: signing in here connects the two.
  const [connecting] = useState(() => (nextPath === CONNECT_PATH ? readPendingConnect() : null));
  const intent = authIntent(nextPath);

  useEffect(() => {
    // A signed-in member has nothing to do here, wherever the link to this page came from.
    if (user) navigate(nextPath ?? "/", { replace: true });
  }, [user, nextPath, navigate]);

  const finishAuth = () => {
    navigate(nextPath ?? "/", { replace: true });
  };

  useEffect(() => {
    restoreFromStorage();
    if (searchParams.get("register") === "1") setMode("register");
  }, [restoreFromStorage, searchParams, setMode]);

  useEffect(() => {
    setOauthConfigLoading(true);
    api.getOAuthConfig()
      .then(setOauthConfig)
      .catch(() => setOauthConfig({ google_enabled: false, turnstile_enabled: false }))
      .finally(() => setOauthConfigLoading(false));
  }, []);

  useEffect(() => {
    resetCaptcha();
  }, [mode, resetCaptcha]);

  const handleProviderSignIn = async (provider: OAuthProvider) => {
    // The terms are accepted after Google or Apple, on the welcome page, before anything is saved.
    setOauthLoading(provider);
    rememberAuthNext(nextPath);
    try {
      await loginWithProvider(provider);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
      setOauthLoading(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (mode === "login") {
      const validationError = validateLoginForm(form.email, form.password);
      if (validationError) {
        toast.error(t(validationError));
        return;
      }
    }

    if (mode === "register" && registerStep === 1) {
      const stepError = validateFullName(form.full_name) ?? validateUsername(form.username);
      if (stepError) {
        toast.error(t(stepError));
        return;
      }
      if (usernameStatus === "checking") {
        toast(t("authValidation.usernameChecking"));
        return;
      }
      if (usernameStatus === "taken") {
        toast.error(t("authValidation.usernameTaken"));
        return;
      }
      if (usernameStatus === "reserved") {
        toast.error(t("authValidation.usernameReserved"));
        return;
      }
      if (usernameStatus === "invalid") {
        toast.error(t("authValidation.usernameInvalid"));
        return;
      }
      setRegisterStep(2);
      requestAnimationFrame(() => document.getElementById("auth-email")?.focus());
      return;
    }

    if (mode === "register") {
      const profileError = validateFullName(form.full_name) ?? validateUsername(form.username);
      if (profileError) {
        toast.error(t(profileError));
        setRegisterStep(1);
        return;
      }
      const validationError = validateRegisterForm(form);
      if (validationError) {
        toast.error(t(validationError));
        return;
      }
      if (form.password !== confirmPassword) {
        toast.error(t("authValidation.passwordMismatch"));
        return;
      }
      if (!form.agree) {
        toast.error(t("agreeTermsRequired"));
        return;
      }
    }

    if (oauthConfigLoading) {
      toast.error(t("loading"));
      return;
    }

    if (captchaShown && !captchaToken) {
      toast.error(t("authValidation.captchaRequired"));
      return;
    }

    setLoading(true);
    try {
      if (mode === "login") {
        try {
          await login(form.email.trim(), form.password, captchaToken ?? undefined);
        } catch (err) {
          // Signed up but never entered the code: go to the code step with a fresh code, keeping the password.
          if (err instanceof ApiError && err.detail === EMAIL_NOT_VERIFIED) {
            resetCaptcha();
            setForm({ code: "" });
            setMode("confirm");
            try {
              await resendConfirmation(form.email.trim());
              toast.success(t("authValidation.newCodeSent"));
            } catch {
              toast.message(t("apiErrors.emailNotVerified"));
            }
            return;
          }
          throw err;
        }
        resetDraft();
        toast.success(t("loginSuccess"));
        finishAuth();
        return;
      }

      if (mode === "confirm") {
        const validationError = validateConfirmForm(form.code);
        if (validationError) {
          toast.error(t(validationError));
          return;
        }
        if (!form.password) {
          toast.error(t("authValidation.passwordRequired"));
          setMode("register");
          return;
        }
        await confirmSignUp({
          email: form.email.trim(),
          code: form.code.trim(),
          password: form.password,
        });
        resetDraft();
        toast.success(t("confirmSuccess"));
        finishAuth();
        return;
      }

      const res = await register({
        email: form.email.trim(),
        password: form.password,
        full_name: form.full_name.trim(),
        username: form.username.trim(),
        captcha_token: captchaToken ?? undefined,
      });

      if (res.confirmation_required) {
        setMode("confirm");
        resetCaptcha();
        toast.success(t("confirmEmailSentDetail"));
        return;
      }

      resetDraft();
      toast.success(t("registerSuccess"));
      finishAuth();
    } catch (err) {
      resetCaptcha();
      toast.error(err instanceof Error ? err.message : t("error"));
      // The name and username are on the first step; send the member back there to fix them.
      if (mode === "register" && err instanceof ApiError && /username|full.?name/i.test(err.detail ?? "")) setRegisterStep(1);
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (next: typeof mode) => {
    setMode(next);
    setRegisterStep(1);
    if (next !== "confirm") {
      setForm({ code: "" });
    }
  };

  const usernameStatusMessage = (() => {
    switch (usernameStatus) {
      case "checking":
        return t("authValidation.usernameChecking");
      case "available":
        return t("authValidation.usernameAvailable");
      case "taken":
        return t("authValidation.usernameTaken");
      case "reserved":
        return t("authValidation.usernameReserved");
      case "invalid":
        return t("authValidation.usernameInvalid");
      case "error":
        return t("authValidation.usernameCheckError");
      default:
        return null;
    }
  })();

  return (
    // Desktop: the community's photo on one side and the form on the other, instead of a small card in an empty
    // screen. Phones keep the centred card.
    <div className="min-h-screen auth-screen lg:grid lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden lg:block" aria-hidden>
        <img src="/landing/landing-911-hero.webp" alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/10" />
        <div className="absolute inset-x-10 bottom-12 space-y-3 text-white">
          <img src="/logo-192.png" alt="" className="h-12 w-12 rounded-2xl" />
          <p className="max-w-md text-3xl font-black leading-tight">{t("landing.heroTitle")}</p>
          <p className="max-w-md text-base text-white/80">{t("landing.heroBody")}</p>
        </div>
      </aside>
      <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-glow">
        <CardHeader className="text-center space-y-4 pb-2">
          <div className="mx-auto w-16 h-16 rounded-2xl overflow-hidden shadow-glow">
            <img src="/logo-192.png" alt={t("appName")} className="w-full h-full object-cover" />
          </div>
          <div>
            <h1 className="text-3xl font-black text-primary">
              {mode === "confirm" ? t("confirmAccount") : t("welcome")}
            </h1>
            <p className="text-muted-foreground mt-2 text-sm">
              {connecting
                ? t("connectSignIn.signInFirst", { provider: connecting.provider })
                : intent
                  ? t(`authIntent.${intent}`)
                  : mode === "confirm"
                    ? t("confirmAccountDesc")
                    : t("appSubtitle")}
            </p>
          </div>

          {connecting ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                clearPendingConnect();
                rememberAuthNext(connecting.next);
                navigate("/auth/welcome", { replace: true });
              }}
            >
              {t("connectSignIn.back")}
            </Button>
          ) : null}
          {mode !== "confirm" && !connecting && (
            <div className="flex bg-muted/50 rounded-xl p-1">
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={cn(
                  "flex-1 py-2.5 rounded-lg text-sm font-medium transition-all",
                  mode === "login" ? "gradient-primary text-white shadow-sm" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t("login")}
              </button>
              <button
                type="button"
                onClick={() => switchMode("register")}
                className={cn(
                  "flex-1 py-2.5 rounded-lg text-sm font-medium transition-all",
                  mode === "register" ? "gradient-primary text-white shadow-sm" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t("register")}
              </button>
            </div>
          )}
        </CardHeader>

        <CardContent>
          {mode !== "confirm" && !(mode === "register" && registerStep === 2) && oauthConfig?.google_enabled && !(connecting?.provider === "Google" && !oauthConfig.apple_enabled) && (
            <div className="space-y-4 mb-4">
              <div className="space-y-3">
                {oauthConfig.apple_enabled && connecting?.provider !== "Apple" ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full gap-2 border-black bg-black text-white hover:bg-black/85 hover:text-white dark:border-white dark:bg-white dark:text-black dark:hover:bg-white/90 dark:hover:text-black"
                    disabled={loading || Boolean(oauthLoading)}
                    onClick={() => void handleProviderSignIn("Apple")}
                  >
                    <AppleIcon />
                    {oauthLoading === "Apple" ? t("redirectingToProvider", { provider: "Apple" }) : t("continueWithApple")}
                  </Button>
                ) : null}
                {connecting?.provider !== "Google" ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full gap-2"
                    disabled={loading || Boolean(oauthLoading)}
                    onClick={() => void handleProviderSignIn("Google")}
                  >
                    <GoogleIcon />
                    {oauthLoading === "Google" ? t("redirectingToProvider", { provider: "Google" }) : t("continueWithGoogle")}
                  </Button>
                ) : null}
              </div>
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-border" />
                <span className="text-xs text-muted-foreground">{t("orContinueWithEmail")}</span>
                <div className="h-px flex-1 bg-border" />
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate={mode === "register"}>
            {mode === "register" && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground" aria-live="polite">
                  {t("registerSteps.progress", { step: registerStep, total: 2 })} ·{" "}
                  <span className="text-foreground">{t(registerStep === 1 ? "registerSteps.profile" : "registerSteps.account")}</span>
                </p>
                <div className="flex gap-1.5" aria-hidden>
                  <span className="h-1 flex-1 rounded-full bg-primary" />
                  <span className={cn("h-1 flex-1 rounded-full", registerStep === 2 ? "bg-primary" : "bg-muted")} />
                </div>
              </div>
            )}
            {mode === "register" && registerStep === 1 && (
              <>
                <div className="space-y-2">
                  <label className="text-sm font-medium" htmlFor="auth-full-name">{t("fullName")}</label>
                  <Input
                    id="auth-full-name"
                    value={form.full_name}
                    onChange={(e) => setForm({ full_name: e.target.value })}
                    autoComplete="name"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium" htmlFor="auth-username">{t("registerSteps.chooseUsername")}</label>
                  <div className="relative">
                    <Input
                      id="auth-username"
                      value={form.username}
                      onChange={(e) => setForm({ username: e.target.value })}
                      required
                      dir="ltr"
                      autoComplete="username"
                      className="pe-10"
                    />
                    <div className="absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none">
                      {usernameStatus === "checking" && (
                        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                      )}
                      {usernameStatus === "available" && (
                        <Check className="w-4 h-4 text-green-500" />
                      )}
                      {(usernameStatus === "taken" || usernameStatus === "invalid" || usernameStatus === "reserved") && (
                        <X className="w-4 h-4 text-destructive" />
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">{t("authValidation.usernameHint")}</p>
                  {usernameStatusMessage && (
                    <p
                      className={cn(
                        "text-xs",
                        usernameStatus === "available" ? "text-green-600 dark:text-green-400" : "text-destructive",
                        usernameStatus === "checking" && "text-muted-foreground",
                        usernameStatus === "error" && "text-amber-600 dark:text-amber-400",
                      )}
                    >
                      {usernameStatusMessage}
                    </p>
                  )}
                </div>
              </>
            )}

            {(mode === "login" || (mode === "register" && registerStep === 2) || mode === "confirm") && (
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="auth-email">{t("email")}</label>
                <Input
                  id="auth-email"
                  type="email"
                  placeholder={t("emailPlaceholder")}
                  value={form.email}
                  onChange={(e) => setForm({ email: e.target.value })}
                  required
                  dir="ltr"
                  autoComplete="email"
                  readOnly={mode === "confirm"}
                />
              </div>
            )}

            {mode === "confirm" && (
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="auth-code">{t("verificationCode")}</label>
                <Input
                  id="auth-code"
                  value={form.code}
                  onChange={(e) => setForm({ code: digitsOnly(e.target.value, CODE_DIGITS) })}
                  required
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                />
              </div>
            )}

            {(mode === "login" || (mode === "register" && registerStep === 2) || (mode === "confirm" && askPasswordOnConfirm)) && (
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="auth-password">{t(mode === "register" ? "registerSteps.createPassword" : "password")}</label>
                <div className="relative">
                  <Input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={(e) => setForm({ password: e.target.value })}
                    required
                    dir="ltr"
                    className="pl-12"
                    autoComplete={mode === "register" ? "new-password" : "current-password"}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? t("hidePassword") : t("showPassword")}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                {mode === "register" && (
                  <p className="text-xs text-muted-foreground">{t("authValidation.passwordHint")}</p>
                )}
              </div>
            )}

            {mode === "register" && registerStep === 2 && (
              <ConfirmPasswordField
                password={form.password}
                value={confirmPassword}
                onChange={setConfirmPassword}
                show={showPassword}
              />
            )}

            {mode === "register" && registerStep === 2 && (
              <label className="flex items-start gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={form.agree}
                  onChange={(e) => setForm({ agree: e.target.checked })}
                  className="mt-1 rounded"
                />
                <span>
                  {t("agreeTerms")}{" "}
                  <Link
                    to="/privacy-policy"
                    state={{ returnTo: `/auth${searchParams.toString() ? `?${searchParams.toString()}` : ""}` }}
                    className="text-primary hover:underline"
                  >
                    {t("privacyPolicy")}
                  </Link>
                  {" "}{t("and")}{" "}
                  <Link
                    to="/terms-of-service"
                    state={{ returnTo: `/auth${searchParams.toString() ? `?${searchParams.toString()}` : ""}` }}
                    className="text-primary hover:underline"
                  >
                    {t("termsOfService")}
                  </Link>
                </span>
              </label>
            )}

            {captchaShown && oauthConfig?.turnstile_site_key && (
              <TurnstileWidget
                siteKey={oauthConfig.turnstile_site_key}
                resetKey={captchaResetKey}
                onToken={setCaptchaToken}
                onExpire={resetCaptcha}
                onError={resetCaptcha}
              />
            )}

            <Button type="submit" className="w-full" disabled={loading || oauthConfigLoading || !captchaReady}>
              {loading
                ? mode === "login"
                  ? t("loggingIn")
                  : mode === "confirm"
                    ? t("confirming")
                    : t("registering")
                : mode === "login"
                  ? t("loginBtn")
                  : mode === "confirm"
                    ? t("confirmBtn")
                    : registerStep === 1
                      ? t("registerSteps.next")
                      : t("registerBtn")}
            </Button>

            {mode === "register" && registerStep === 2 && (
              <button
                type="button"
                onClick={() => setRegisterStep(1)}
                className="block w-full text-center text-sm text-muted-foreground hover:text-primary transition-colors"
              >
                {t("registerSteps.back")}
              </button>
            )}

            {mode === "login" && (
              <Link to="/auth/forgot-password" className="block w-full text-center text-sm text-muted-foreground hover:text-primary transition-colors">
                {t("forgotPassword")}
              </Link>
            )}

            {mode === "confirm" && (
              <>
                <button
                  type="button"
                  disabled={resendLoading || !form.email}
                  onClick={async () => {
                    setResendLoading(true);
                    try {
                      await resendConfirmation(form.email.trim());
                      toast.success(t("resendCodeSent"));
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : t("error"));
                    } finally {
                      setResendLoading(false);
                    }
                  }}
                  className="block w-full text-center text-sm text-muted-foreground hover:text-primary transition-colors disabled:opacity-50"
                >
                  {resendLoading ? t("resending") : t("resendCode")}
                </button>
                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  className="block w-full text-center text-sm text-muted-foreground hover:text-primary transition-colors"
                >
                  {t("backToLogin")}
                </button>
              </>
            )}
          </form>
        </CardContent>
      </Card>
      </div>
    </div>
  );
}

function AppleIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}
