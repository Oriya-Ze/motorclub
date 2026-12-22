import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { useDialog } from "@/hooks/useDialog";
import { allowPushes, askLater, listenForPushes, resumePushes } from "@/lib/pushNotifications";

/** The iPhone app's pushes: a tap opens its page, and a signed-in member is asked once, after an explanation. */
export default function AppPush() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [offer, setOffer] = useState(false);

  useEffect(() => listenForPushes((link) => navigate(link)), [navigate]);

  const signedIn = Boolean(user && !user.account_setup_pending);
  useEffect(() => {
    setOffer(false);
    if (!signedIn) return;
    let gone = false;
    // A moment after signing in, not on top of the page that is still opening.
    const timer = window.setTimeout(() => {
      resumePushes()
        .then(({ offer: ask }) => !gone && setOffer(ask))
        .catch(() => undefined);
    }, 2000);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [signedIn, user?.id]);

  if (!offer || pathname.startsWith("/auth")) return null;
  return <PushPrompt onClose={() => setOffer(false)} />;
}

function PushPrompt({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const titleId = useId();
  const bodyId = useId();
  const [pending, setPending] = useState(false);
  const later = () => {
    askLater();
    onClose();
  };
  const dialogRef = useDialog(true, later);

  const allow = async () => {
    setPending(true);
    try {
      await allowPushes();
    } finally {
      onClose();
    }
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-[250] flex items-end justify-center p-4 text-foreground outline-none sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
    >
      <button type="button" className="absolute inset-0 bg-black/60" aria-label={t("close")} onClick={later} />
      <div className="relative w-full max-w-md space-y-3 rounded-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <h2 id={titleId} className="text-lg font-semibold">{t("push.promptTitle")}</h2>
        <div id={bodyId} className="space-y-2 text-sm text-muted-foreground">
          <p>{t("push.promptBody")}</p>
          <p>{t("push.promptPrivacy")}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={later}>{t("push.later")}</Button>
          <Button type="button" className="flex-1 !shadow-none" disabled={pending} onClick={() => void allow()}>
            {t("push.allow")}
          </Button>
        </div>
      </div>
    </div>
  );
}
