import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export interface OverflowMenuItem {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  /** Deleting and removing: red text, and only ever inside this menu. */
  destructive?: boolean;
  disabled?: boolean;
}

/**
 * The "⋯" button and its menu, for actions that should not sit in plain sight: report, delete, secondary settings.
 * 44px target; Escape or a click outside closes it; arrow keys move between items.
 */
export default function OverflowMenu({
  items,
  label,
  className,
  buttonClassName,
  align = "end",
}: {
  items: OverflowMenuItem[];
  label?: string;
  className?: string;
  buttonClassName?: string;
  align?: "start" | "end";
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // Opens upward when the space below (minus the phone's floating bottom bar) cannot hold it.
  const [upward, setUpward] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    const onDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const entries = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
        const at = entries.indexOf(document.activeElement as HTMLElement);
        const next = event.key === "ArrowDown" ? (at + 1) % entries.length : (at - 1 + entries.length) % entries.length;
        entries[next]?.focus();
        event.preventDefault();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div ref={rootRef} className={cn("relative", className)} onClick={(event) => event.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          if (!open && buttonRef.current) {
            const rect = buttonRef.current.getBoundingClientRect();
            const menuHeight = items.length * 44 + 12;
            const bottomBar = window.matchMedia("(min-width: 768px)").matches ? 0 : 96;
            setUpward(window.innerHeight - bottomBar - rect.bottom < menuHeight && rect.top > menuHeight + 72);
          }
          setOpen((value) => !value);
        }}
        aria-label={label ?? t("moreOptions")}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          buttonClassName,
        )}
      >
        <MoreHorizontal className="h-5 w-5" aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          className={cn(
            "absolute z-30 min-w-[190px] rounded-xl glass-card !bg-card/95 py-1",
            upward ? "bottom-full mb-1" : "top-full mt-1",
            align === "end" ? "end-0" : "start-0",
          )}
        >
          {items.map(({ label: itemLabel, icon: Icon, onSelect, destructive, disabled }) => (
            <button
              key={itemLabel}
              type="button"
              role="menuitem"
              disabled={disabled}
              onClick={() => {
                setOpen(false);
                onSelect();
              }}
              className={cn(
                "flex min-h-11 w-full items-center gap-2.5 px-4 py-2 text-start text-sm font-medium hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.08] focus-visible:outline-none disabled:opacity-50",
                destructive && "text-destructive",
              )}
            >
              {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden />}
              {itemLabel}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
