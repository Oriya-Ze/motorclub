import { Calendar, Clapperboard, ImagePlus, ShoppingBag, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

/**
 * What the "+" opens: every kind of publishing in one place — a post, a story, a product, and an event for
 * business accounts (only they can create events). A sheet from the bottom on phones, a small panel beside the
 * rail on desktop.
 */
export default function CreateMenu({ open, onClose, onPost }: { open: boolean; onClose: () => void; onPost: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const panelRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>("button[data-first]")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      returnFocus.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const items = [
    { id: "post", icon: ImagePlus, run: onPost },
    { id: "story", icon: Clapperboard, run: () => navigate("/stories/create") },
    { id: "product", icon: ShoppingBag, run: () => navigate("/shop?create=1") },
    ...(user?.account_type === "business" ? [{ id: "event", icon: Calendar, run: () => navigate("/events?create=1") }] : []),
  ];

  return createPortal(
    <div className="fixed inset-0 z-[60]" role="presentation">
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] md:bg-black/20 md:backdrop-blur-0" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-menu-title"
        className={cn(
          "absolute glass-card !bg-card/95 p-3",
          "inset-x-0 bottom-0 rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))]",
          "md:inset-x-auto md:bottom-20 md:start-[96px] md:w-80 md:rounded-2xl md:pb-3",
        )}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-foreground/20 md:hidden" aria-hidden />
        <div className="flex items-center justify-between px-1 pb-2">
          <h2 id="create-menu-title" className="text-base font-black">{t("createMenu.title")}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground hover:bg-foreground/[0.07]"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <ul className="space-y-1">
          {items.map(({ id, icon: Icon, run }, index) => (
            <li key={id}>
              <button
                type="button"
                data-first={index === 0 ? "" : undefined}
                onClick={() => {
                  onClose();
                  run();
                }}
                className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-start transition-colors hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-foreground/[0.06] text-primary">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{t(`createMenu.${id}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`createMenu.${id}Hint`)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
