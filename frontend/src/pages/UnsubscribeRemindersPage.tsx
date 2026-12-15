import { useMutation } from "@tanstack/react-query";
import { BellOff, CheckCircle2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { api } from "@/lib/api";

/**
 * The link in a vehicle reminder email. It works without signing in. It asks for one tap rather than acting
 * on load, because some mail filters open every link in an email.
 */
export default function UnsubscribeRemindersPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const unsubscribe = useMutation({ mutationFn: () => api.unsubscribeVehicleReminders(token) });

  return (
    <div className="mx-auto max-w-md py-10">
      <Card>
        <CardContent className="space-y-4 pt-6 pb-6 text-center">
          {unsubscribe.isSuccess ? (
            <>
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" aria-hidden />
              <h1 className="text-lg font-semibold">{t("passport.unsubscribe.done")}</h1>
              <p className="text-sm text-muted-foreground">{t("passport.unsubscribe.doneBody")}</p>
            </>
          ) : (
            <>
              <BellOff className="mx-auto h-10 w-10 text-primary" aria-hidden />
              <h1 className="text-lg font-semibold">{t("passport.unsubscribe.title")}</h1>
              <p className="text-sm text-muted-foreground">{t("passport.unsubscribe.body")}</p>
              {unsubscribe.isError && (
                <p role="alert" className="text-sm text-destructive">{unsubscribe.error.message}</p>
              )}
              <Button onClick={() => unsubscribe.mutate()} disabled={!token || unsubscribe.isPending}>
                {t("passport.unsubscribe.button")}
              </Button>
            </>
          )}
          <Link to="/" className="block text-sm text-muted-foreground underline hover:text-foreground">
            {t("passport.unsubscribe.home")}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
