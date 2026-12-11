import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";
import { buttonClassName } from "@/components/ui/Button";
import { safeInternalNext } from "@/lib/authNext";
import { cn } from "@/lib/utils";

/** Sign-in and sign-up links that bring a visitor back to the page they were reading. */
function useAuthLinks() {
  const { pathname, search } = useLocation();
  const next = safeInternalNext(`${pathname}${search}`);
  const suffix = next ? `next=${encodeURIComponent(next)}` : "";
  return {
    login: suffix ? `/auth?${suffix}` : "/auth",
    register: suffix ? `/auth?register=1&${suffix}` : "/auth?register=1",
  };
}

/** In place of a form or button a visitor without an account cannot use (comment, review, reply). */
export function GuestActionLink({ text, className }: { text: string; className?: string }) {
  const { t } = useTranslation();
  const links = useAuthLinks();
  return (
    <p className={cn("text-sm text-muted-foreground", className)}>
      {text}{" "}
      <Link to={links.register} className="font-medium text-primary hover:underline">{t("register")}</Link>
      {" · "}
      <Link to={links.login} className="font-medium text-primary hover:underline">{t("login")}</Link>
    </p>
  );
}

/** Bottom bar on every page a visitor reads: the app is open to look at; taking part needs an account. */
export function GuestJoinBar() {
  const { t } = useTranslation();
  const links = useAuthLinks();
  return (
    <aside
      className="fixed bottom-0 inset-x-0 z-50 border-t border-border/50 bg-background/95 backdrop-blur-xl pb-safe"
      aria-label={t("guest.joinTitle")}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{t("guest.joinTitle")}</p>
          <p className="hidden text-xs text-muted-foreground sm:block">{t("guest.joinText")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link to={links.login} className={buttonClassName({ variant: "outline", size: "sm" })}>{t("login")}</Link>
          <Link to={links.register} className={buttonClassName({ size: "sm" })}>{t("register")}</Link>
        </div>
      </div>
    </aside>
  );
}
