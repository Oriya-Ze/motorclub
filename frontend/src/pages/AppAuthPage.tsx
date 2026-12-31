import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { Button, buttonClassName } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { authIntent, safeInternalNext } from "@/lib/authNext";
import { setTermsAccepted, termsAccepted } from "@/lib/termsAcceptance";

/** /auth inside the iPhone app: the form itself is the website's, in the system's sign-in sheet (lib/nativeSignIn.ts). */
export default function AppAuthPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, loginFromApp } = useAuth();
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(termsAccepted);
  const next = safeInternalNext(params.get("next"));
  const intent = authIntent(next);

  useEffect(() => {
    if (user) navigate(next ?? "/", { replace: true });
  }, [user, next, navigate]);

  const open = async (mode: "login" | "register") => {
    if (!agreed) {
      toast.error(t("appSignIn.agreeFirst"));
      return;
    }
    setBusy(true);
    try {
      if (await loginFromApp(mode)) toast.success(t("loginSuccess"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
    } finally {
      setBusy(false);
    }
  };

  // The button that brought the person here says which of the two they meant; it comes first.
  const registerFirst = params.get("register") === "1";
  const register = (
    <Button key="register" type="button" size="lg" variant={registerFirst ? "default" : "outline"} className="w-full" disabled={busy || !agreed} onClick={() => void open("register")}>
      {t("register")}
    </Button>
  );
  const login = (
    <Button key="login" type="button" size="lg" variant={registerFirst ? "outline" : "default"} className="w-full" disabled={busy || !agreed} onClick={() => void open("login")}>
      {t("login")}
    </Button>
  );

  return (
    <div className="min-h-screen gradient-bg flex flex-col items-center justify-center gap-8 px-6 pb-10 pt-[calc(2.5rem+env(safe-area-inset-top))]">
      <div className="max-w-sm space-y-4 text-center">
        <img src="/logo-192.png" alt="" className="mx-auto h-24 w-24 rounded-3xl shadow-glow" />
        <h1 className="text-3xl font-black">{t("appSignIn.title")}</h1>
        <p className="text-muted-foreground">{intent ? t(`authIntent.${intent}`) : t("appSubtitle")}</p>
      </div>
      <div className="w-full max-w-sm space-y-3">
        <label className="flex items-start gap-3 rounded-[18px] border border-border/60 bg-card/40 p-3 text-start text-sm leading-relaxed">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => {
              setAgreed(e.target.checked);
              setTermsAccepted(e.target.checked);
            }}
            className="mt-1 h-5 w-5 shrink-0 rounded"
          />
          <span>
            <Trans
              i18nKey="appSignIn.agree"
              components={{
                terms: <Link to="/terms-of-service" className="font-semibold text-primary underline" />,
                privacy: <Link to="/privacy-policy" className="font-semibold text-primary underline" />,
              }}
            />
          </span>
        </label>
        {registerFirst ? [register, login] : [login, register]}
        <p className="px-2 pt-1 text-center text-xs text-muted-foreground">{t("appSignIn.sheetHint")}</p>
        <Link to="/feed" className={buttonClassName({ variant: "ghost", className: "w-full" })}>
          {t("landing.browse")}
        </Link>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-3 text-sm text-muted-foreground">
        <Link to="/privacy-policy" className="hover:text-foreground">{t("privacyPolicy")}</Link>
        <Link to="/terms-of-service" className="hover:text-foreground">{t("termsOfService")}</Link>
        <LanguageSwitcher />
      </div>
    </div>
  );
}
