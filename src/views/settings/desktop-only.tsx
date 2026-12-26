import { useT } from "@/lib/i18n";
import { isAndroid, isMobilePhoneLayout } from "@/lib/platform";

export function isAndroidSettings() {
  return isAndroid() || isMobilePhoneLayout();
}

export function DesktopBadge() {
  const t = useT();
  return (
    <span className="rounded-md border border-edge px-2 py-0.5 text-xs font-semibold text-ink-muted">
      {t("Desktop Only")}
    </span>
  );
}
