import { useMemo, useState, useSyncExternalStore } from "react";
import type { CustomTheme } from "@/lib/custom-themes";
import { useT } from "@/lib/i18n";
import {
  grantThemeJsConsent,
  hasThemeJsConsent,
  needsThemeJsConsent,
  revokeThemeJsConsent,
  subscribeThemeJsConsent,
} from "@/lib/theme-js-consent";
import { scanTheme } from "@/lib/theme-scan";
import { AlertTriangle } from "../../icons";
import { ModalButton, SettingsModal } from "../../kit";
import { SButton } from "../../ui";

function ScriptAccess() {
  const t = useT();
  return (
    <p className="text-pretty text-ink-muted">
      {t(
        "Theme scripts get full access to Harbor and your files. Only run a script from a theme you trust.",
      )}
    </p>
  );
}

export function ThemeScriptReview({
  theme,
  onImport,
  onClose,
}: {
  theme: CustomTheme;
  onImport?: (theme: CustomTheme) => void;
  onClose: () => void;
}) {
  const t = useT();
  const blocked = useMemo(() => scanTheme(theme).verdict === "block", [theme]);

  const finish = (allow: boolean) => {
    if (allow && !blocked) grantThemeJsConsent(theme);
    onImport?.(theme);
    onClose();
  };

  return (
    <SettingsModal open width={760} title={t("Review theme script")} onClose={onClose}>
      <div className="flex items-start gap-3 rounded-md bg-elevated p-4 text-[15px] leading-[22px]">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-danger" />
        <div className="min-w-0 space-y-1">
          <p className="font-semibold text-ink [overflow-wrap:anywhere]">
            {t("{name} includes JavaScript.", { name: `\u2068${theme.name}\u2069` })}
          </p>
          <ScriptAccess />
          {blocked && (
            <p className="font-semibold text-danger">
              {t("Harbor blocked this script because the theme contains unsafe code.")}
            </p>
          )}
        </div>
      </div>
      <pre
        role="region"
        aria-label={t("Review theme script")}
        dir="ltr"
        tabIndex={0}
        className="min-h-32 overflow-auto rounded-md bg-canvas p-4 text-start font-mono text-[13px] leading-5 whitespace-pre-wrap text-ink select-text [overflow-wrap:anywhere] ring-1 ring-inset ring-edge-soft"
      >
        <code>{theme.js}</code>
      </pre>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5">
        <ModalButton ghost={!onImport && !blocked} onClick={() => finish(false)}>
          {onImport ? t("Import with script off") : t("Cancel")}
        </ModalButton>
        {!blocked && (
          <ModalButton ghost={!!onImport} onClick={() => finish(true)}>
            {onImport ? t("Import and run script") : t("Run this theme's script")}
          </ModalButton>
        )}
      </div>
    </SettingsModal>
  );
}

export function ThemeScriptConsent({ theme }: { theme: CustomTheme }) {
  const t = useT();
  const [review, setReview] = useState<CustomTheme | null>(null);
  const allowed = useSyncExternalStore(subscribeThemeJsConsent, () => hasThemeJsConsent(theme));
  if (!allowed && !needsThemeJsConsent(theme)) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-md bg-elevated px-4 py-3 text-[15.5px] leading-[22px]">
      <div className="flex min-w-0 flex-[1_1_22rem] items-start gap-2.5">
        <AlertTriangle
          size={18}
          strokeWidth={2.2}
          className={`mt-0.5 shrink-0 ${allowed ? "text-ink-muted" : "text-danger"}`}
        />
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold text-ink">
            {allowed ? t("This theme's script is running") : t("This theme's script is turned off")}
          </p>
          <ScriptAccess />
        </div>
      </div>
      <SButton
        className="ms-auto"
        variant={allowed ? "secondary" : "primary"}
        onClick={() => (allowed ? revokeThemeJsConsent(theme.id) : setReview(theme))}
      >
        {allowed ? t("Turn off script") : t("Review theme script")}
      </SButton>
      {review && <ThemeScriptReview theme={review} onClose={() => setReview(null)} />}
    </div>
  );
}
