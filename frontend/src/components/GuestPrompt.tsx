import { UserPlus, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";
import { buttonClassName } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { safeInternalNext } from "@/lib/authNext";
import { cn } from "@/lib/utils";

/** What a visitor tried to do; the dialog names it so they know why they are asked to join. */
export type GuestAction =
  | "like"
  | "comment"
  | "save"
  | "report"
  | "block"
  | "follow"
  | "message"
  | "review"
  | "joinEvent"
  | "reply"
  | "topic"
  | "contactSeller"
  | "publish"
  | "followVehicle";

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

const GuestPromptContext = createContext<(action: GuestAction) => void>(() => undefined);

/** Holds the one "sign up or sign in" dialog every page opens when a visitor tries something that needs an account. */
export function GuestPromptProvider({ children }: { children: ReactNode }) {
  const [action, setAction] = useState<GuestAction | null>(null);
  const { pathname } = useLocation();

  // Leaving the page (or following one of the dialog's links) closes it.
  useEffect(() => setAction(null), [pathname]);

  return (
    <GuestPromptContext.Provider value={setAction}>
      {children}
      {action && <JoinDialog action={action} onClose={() => setAction(null)} />}
    </GuestPromptContext.Provider>
  );
}

/**
 * Guards an action that needs an account. Signed in: returns true and the caller goes on.
 * A visitor: opens the join dialog and returns false.
 */
export function useRequireAccount() {
  const { user } = useAuth();
  const open = useContext(GuestPromptContext);
  return useCallback(
    (action: GuestAction) => {
      if (user) return true;
      open(action);
      return false;
    },
    [user, open],
  );
}

function JoinDialog({ action, onClose }: { action: GuestAction; onClose: () => void }) {
  const { t } = useTranslation();
  const links = useAuthLinks();
  const registerRef = useRef<HTMLAnchorElement>(null);
  const returnFocus = useRef<Element | null>(null);

  useEffect(() => {
    returnFocus.current = document.activeElement;
    registerRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (returnFocus.current instanceof HTMLElement) returnFocus.current.focus();
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[300] flex items-end justify-center p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-join-title"
      aria-describedby="guest-join-body"
    >
      <button type="button" className="absolute inset-0 bg-black/60" aria-label={t("close")} onClick={onClose} tabIndex={-1} />
      <div className="relative w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-5 text-center shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute end-3 top-3 rounded-lg p-1.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          aria-label={t("close")}
        >
          <X className="h-4 w-4" />
        </button>
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/15 text-primary">
          <UserPlus className="h-6 w-6" aria-hidden />
        </div>
        <div className="space-y-1.5">
          <h2 id="guest-join-title" className="text-lg font-bold">{t("guest.dialogTitle")}</h2>
          <p id="guest-join-body" className="text-sm text-muted-foreground">
            {t(`guest.reason.${action}`)} {t("guest.dialogBody")}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Link ref={registerRef} to={links.register} className={buttonClassName({ className: "w-full justify-center" })}>
            {t("register")}
          </Link>
          <Link to={links.login} className={buttonClassName({ variant: "outline", className: "w-full justify-center" })}>
            {t("login")}
          </Link>
          <button type="button" onClick={onClose} className="py-1.5 text-sm text-muted-foreground hover:text-foreground">
            {t("guest.notNow")}
          </button>
        </div>
      </div>
    </div>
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
      <div className={cn("mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3")}>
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
