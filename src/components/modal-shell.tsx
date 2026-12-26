import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { pushBackHandler } from "@/lib/back-intercept";

const EXIT_MS = 190;

export function useModalExit(onClose: () => void, open = true) {
  const [closing, setClosing] = useState(false);
  const fired = useRef(false);
  const close = useCallback(() => {
    if (fired.current) return;
    fired.current = true;
    setClosing(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    fired.current = false;
    setClosing(false);
  }, [open]);

  useEffect(() => {
    if (!closing) return;
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = window.setTimeout(onClose, reduce ? 0 : EXIT_MS);
    return () => window.clearTimeout(id);
  }, [closing, onClose]);

  return { closing, close };
}

export function useEscape(
  onDismiss: () => void,
  active = true,
  scope?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if ((e.target as Element | null)?.closest?.("[data-dropdown-menu]")) return;
      if (scope) {
        // A nested career profile must not dismiss the event behind it as well.
        const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
        if (dialogs[dialogs.length - 1] !== scope.current) return;
      }
      e.stopImmediatePropagation();
      onDismiss();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onDismiss, active, scope]);
}

const TABBABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function useTabInside(dialogRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (e.key !== "Tab" || !dialog) return;
      const active = document.activeElement;
      if (active?.closest("[data-dropdown-menu]")) return;
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== dialog) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(TABBABLE)].filter(
        (item) => item.tabIndex >= 0 && item.getClientRects().length > 0,
      );
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (edge && active !== edge && dialog.contains(active)) return;
      e.preventDefault();
      (e.shiftKey ? items[items.length - 1] : items[0])?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dialogRef]);
}

export function ModalShell({
  closing,
  onDismiss,
  width = 640,
  labelledBy,
  backdropClassName,
  portalTarget,
  dismissOnBackdrop = true,
  children,
}: {
  closing: boolean;
  onDismiss: () => void;
  width?: number;
  labelledBy?: string;
  backdropClassName?: string;
  portalTarget?: Element;
  /**
   * Off for a dialog holding state a stray click must not destroy. The backdrop then
   * becomes a drag region instead, so the window can still be moved around the dialog.
   */
  dismissOnBackdrop?: boolean;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useEscape(onDismiss, true, dialogRef);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useEffect(
    () =>
      // Android's Back and the mouse's Back button close the dialog, not the page under it.
      pushBackHandler(() => {
        dismissRef.current();
        return true;
      }),
    [],
  );
  useTabInside(dialogRef);

  return createPortal(
    <div
      className={`fixed inset-0 z-[240] grid place-items-center p-8 ${backdropClassName ?? "bg-black/50"} ${
        closing ? "animate-scrim-out" : "animate-scrim-in"
      }`}
      data-harbor-modal
      data-tauri-drag-region={dismissOnBackdrop ? undefined : ""}
      onMouseDown={(e) => {
        if (dismissOnBackdrop && e.target === e.currentTarget) onDismiss();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onMouseDown={(e) => e.stopPropagation()}
        style={{ width: `min(${width}px, 100%)` }}
        className={`flex max-h-[86vh] flex-col overflow-hidden rounded-md bg-surface shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)] ring-1 ring-edge ${
          closing ? "animate-dialog-out" : "animate-dialog-in"
        }`}
      >
        {children}
      </div>
    </div>,
    portalTarget ?? document.body,
  );
}
