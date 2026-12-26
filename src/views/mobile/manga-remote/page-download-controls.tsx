import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, Monitor, Smartphone } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useRegisterSheet } from "../mobile-sheet-lock";
import type { PageDownloadDestination } from "./page-download";

/** A long press opens the chooser without also dispatching the ordinary click. */
export function PageDownloadButton({
  label,
  onPress,
  onHold,
  disabled,
  busy,
  pressed,
  className,
  children,
}: {
  label: string;
  onPress: () => void;
  onHold: () => void;
  disabled?: boolean;
  busy?: boolean;
  pressed?: boolean;
  className: string;
  children?: React.ReactNode;
}) {
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const start = useRef({ x: 0, y: 0 });
  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-busy={busy}
      aria-pressed={pressed}
      disabled={disabled}
      className={`${className} touch-none select-none disabled:opacity-40`}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0 || disabled) return;
        cancel();
        held.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        timer.current = window.setTimeout(() => {
          held.current = true;
          onHold();
        }, 500);
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel();
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        cancel();
      }}
      onPointerCancel={(e) => {
        e.stopPropagation();
        cancel();
      }}
      onPointerLeave={cancel}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        cancel();
        if (!held.current && !disabled) {
          held.current = true;
          onHold();
        }
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (held.current && e.detail !== 0) {
          held.current = false;
          return;
        }
        held.current = false;
        onPress();
      }}
    >
      {busy ? (
        <LoaderCircle size={19} className="animate-spin motion-reduce:animate-none" />
      ) : (
        <Download size={20} strokeWidth={2.2} />
      )}
      {children}
    </button>
  );
}

export function PageDownloadDestinationDialog({
  preferred,
  canPC,
  page,
  onClose,
  onConfirm,
}: {
  preferred: PageDownloadDestination | null;
  canPC: boolean;
  page?: number;
  onClose: () => void;
  onConfirm: (destination: PageDownloadDestination, remember: boolean) => void;
}) {
  const t = useT();
  const [destination, setDestination] = useState<PageDownloadDestination>(
    preferred === "pc" && !canPC ? "phone" : (preferred ?? (canPC ? "pc" : "phone")),
  );
  const [remember, setRemember] = useState(preferred !== null);
  const dialog = useRef<HTMLDialogElement>(null);
  useRegisterSheet(true);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={t("Download destination")}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-edge-soft bg-elevated p-5 text-ink shadow-xl backdrop:bg-black/60"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
        <div>
          <h2 className="text-lg font-semibold">{t("Download destination")}</h2>
          <p className="mt-1 text-sm text-ink-muted">
            {page == null
              ? t("Choose where to save manga pages.")
              : t("Choose where to download page {n}.", { n: page })}
          </p>
        </div>
        <fieldset className="flex flex-col gap-2" aria-label={t("Download destination")}>
          {(
            [
              {
                id: "pc",
                Icon: Monitor,
                title: t("Download to PC"),
                description: t("Save to the desktop manga download folder."),
              },
              {
                id: "phone",
                Icon: Smartphone,
                title: t("Download to phone"),
                description: t("Save to the browser downloads on your phone."),
              },
            ] as const
          ).map(({ id, Icon, title, description }) => (
            <label
              key={id}
              className={`flex items-center gap-3 rounded-xl border p-3 ${destination === id ? "border-accent bg-accent-soft" : "border-edge-soft"} ${id === "pc" && !canPC ? "opacity-40" : ""}`}
            >
              <Icon size={21} className="shrink-0" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-semibold">{title}</span>
                <span className="text-xs text-ink-muted">{description}</span>
              </span>
              <input
                type="radio"
                name="manga-page-download-destination"
                value={id}
                checked={destination === id}
                disabled={id === "pc" && !canPC}
                onChange={() => setDestination(id)}
                className="accent-accent"
              />
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2.5 text-sm font-medium">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 accent-accent"
          />
          {t("Save choice")}
        </label>
        <p className="text-xs text-ink-muted">
          {t("Hold the download button to change your choice.")}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="rounded-full px-4 py-2.5 text-sm font-semibold text-ink-muted"
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-canvas"
            disabled={destination === "pc" && !canPC}
            onClick={() => onConfirm(destination, remember)}
          >
            {page == null ? t("Save") : t("Download")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
