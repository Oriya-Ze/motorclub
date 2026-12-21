import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import Avatar from "@/components/Avatar";
import LogoLoader from "@/components/LogoLoader";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { useAuth } from "@/contexts/AuthContext";
import { api, ApiError } from "@/lib/api";
import { clearPendingGoogleSignup } from "@/lib/googleSignup";
import { clearPendingConnect, CONNECT_PATH, readPendingConnect } from "@/lib/signInConnect";

/** The last step of "I already have an account": signed in to it, the person confirms connecting Google or Apple. */
export default function ConnectSignInPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const [pending] = useState(readPendingConnect);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <LogoLoader fullScreen />;
  if (!pending) return <Navigate to="/" replace />;
  if (!user) return <Navigate to={`/auth?next=${CONNECT_PATH}`} replace />;
  const provider = pending.provider;

  const leave = () => {
    clearPendingConnect();
    clearPendingGoogleSignup();
    navigate(pending.next ?? "/", { replace: true });
  };

  const connect = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.connectSignIn({ access_token: pending.access_token, id_token: pending.id_token });
      toast.success(t("connectSignIn.done", { provider }));
      leave();
    } catch (err) {
      const detail = err instanceof ApiError ? err.detail : "";
      setError(
        detail === "google_signup_expired"
          ? t("connectSignIn.expired", { provider })
          : detail === "sign_in_already_used"
            ? t("connectSignIn.used", { provider })
            : err instanceof Error
              ? err.message
              : t("error")
      );
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen gradient-bg flex items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-glow">
        <CardContent className="space-y-5 pt-8 pb-8 text-center">
          <h1 className="text-2xl font-display tracking-wide">{t("connectSignIn.title", { provider })}</h1>
          <div className="flex items-center justify-center gap-3">
            <Avatar user={user} />
            <div className="min-w-0 text-start">
              <p className="truncate font-medium"><bdi>{user.full_name}</bdi></p>
              <p className="truncate text-sm text-muted-foreground" dir="ltr">@{user.username}</p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{t("connectSignIn.body", { provider })}</p>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="space-y-2">
            <Button type="button" className="w-full" disabled={saving} onClick={() => void connect()}>
              {saving ? t("connectSignIn.saving") : t("connectSignIn.confirm", { provider })}
            </Button>
            <Button type="button" variant="ghost" className="w-full" disabled={saving} onClick={leave}>
              {t("connectSignIn.notNow")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
