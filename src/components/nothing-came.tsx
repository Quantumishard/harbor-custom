import { RefreshCw } from "lucide-react";
import { useEffect, useRef } from "react";
import { useT } from "@/lib/i18n";

/** Stands where the titles of a page would be when none could be loaded. */
export function NothingCame({
  title,
  onRetry,
  pageListens = false,
}: {
  title: string;
  onRetry: () => void;
  /** The page asks again by itself when the PC is back online. */
  pageListens?: boolean;
}) {
  const t = useT();
  const retry = useRef(onRetry);
  retry.current = onRetry;

  useEffect(() => {
    if (pageListens) return;
    const online = () => retry.current();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [pageListens]);

  return (
    <section
      role="alert"
      className="flex flex-col items-center gap-3 px-6 py-16 text-center text-ink"
    >
      <h2 className="font-display text-[28px] font-medium leading-tight tracking-tight">{title}</h2>
      <p className="text-[15px] text-ink-muted">
        {t("Harbor couldn't reach the catalog servers.")}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 inline-flex h-11 items-center gap-2 rounded-full bg-elevated px-5 text-[14px] font-medium text-ink ring-1 ring-edge-soft transition-colors hover:bg-raised"
      >
        <RefreshCw size={15} />
        {t("Try again")}
      </button>
    </section>
  );
}
