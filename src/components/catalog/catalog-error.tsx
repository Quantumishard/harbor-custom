import { useT } from "@/lib/i18n";

export function CatalogError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="flex flex-col items-center gap-4 px-8 py-16 text-center">
      <p className="max-w-sm text-sm leading-relaxed text-ink-muted">
        {t("Harbor couldn't reach the catalog servers. Check your connection and try again.")}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="flex h-11 items-center rounded-full bg-ink px-6 text-sm font-semibold text-canvas transition-transform active:scale-95"
      >
        {t("Try again")}
      </button>
    </div>
  );
}
