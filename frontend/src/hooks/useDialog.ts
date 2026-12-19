import { useEffect, useRef } from "react";
import { trackDialog } from "@/lib/dialogHistory";

/**
 * What every dialog does: Escape closes the one on top, Back closes it instead of leaving the page, focus moves into it
 * and returns to where it was. Put the returned ref on the element with role="dialog" and tabIndex={-1}.
 */
export function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // Callers pass a new function on every render; the effect should run only when the dialog opens or closes.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Read while rendering: by the time the effect runs, a field with autoFocus already has the focus.
  const openerRef = useRef<HTMLElement | null>(null);
  if (!open) openerRef.current = null;
  else if (!openerRef.current && document.activeElement instanceof HTMLElement) openerRef.current = document.activeElement;

  useEffect(() => {
    if (!open) return;
    const opener = openerRef.current;
    const dialog = ref.current;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs[dialogs.length - 1] !== ref.current) return;
      // An open menu or list inside the dialog takes the first Escape.
      if (ref.current?.querySelector('[role="menu"], [role="listbox"]')) return;
      event.stopPropagation();
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey, true);
    const untrack = trackDialog(() => onCloseRef.current());
    return () => {
      document.removeEventListener("keydown", onKey, true);
      untrack();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  return ref;
}
