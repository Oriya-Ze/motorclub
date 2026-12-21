import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useSearchParams } from "react-router-dom";
import LogoLoader from "@/components/LogoLoader";
import { Button, buttonClassName } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { APP_SCHEME } from "@/lib/appShell";
import { appSignIn } from "@/lib/appSignIn";

/** Where the iPhone app's sign-in sheet opens. Everything it brought was read already (lib/appSignIn.ts). */
export function AppSignInStart() {
  const [params] = useSearchParams();
  return <Navigate to={params.get("mode") === "register" ? "/auth?register=1" : "/auth"} replace />;
}

/** The end of the sheet: signed in, and back to the app with a one-time code. */
export function AppSignInDone() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const hand = useCallback(async () => {
    if (!appSignIn) return;
    setError(null);
    try {
      const { code } = await api.createAppSignInCode(appSignIn.challenge);
      const url = `${APP_SCHEME}://auth?code=${encodeURIComponent(code)}`;
      setLink(url);
      window.location.href = url;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error"));
    }
  }, [t]);

  useEffect(() => {
    if (!user || started.current) return;
    started.current = true;
    void hand();
  }, [user, hand]);

  if (!appSignIn) return <Navigate to="/" replace />;
  if (loading) return <LogoLoader fullScreen />;
  if (!user) return <Navigate to="/auth" replace />;

  return (
    <div className="min-h-screen gradient-bg flex items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-glow">
        <CardContent className="space-y-4 pt-8 pb-8 text-center">
          {error ? (
            <>
              <p role="alert" className="text-sm text-destructive">{error}</p>
              <Button type="button" className="w-full" onClick={() => void hand()}>{t("loadError.retry")}</Button>
            </>
          ) : (
            <>
              <h1 className="text-xl font-bold">{t("appSignIn.returning")}</h1>
              {link ? (
                <a href={link} className={buttonClassName({ className: "w-full" })}>{t("appSignIn.open")}</a>
              ) : (
                <div className="flex justify-center"><LogoLoader /></div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
