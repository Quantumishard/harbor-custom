import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { addonLogoSrc } from "@/components/addon-logo";
import { TvMenuKeys } from "@/components/tv-modal-close";
import { useT } from "@/lib/i18n";
import { useCloseOnBack } from "@/lib/use-close-on-back";

/** "All" over the sources: which add-on they come from. */
export function AddonMenu({
  value: filter,
  onPick: setFilter,
  options: addonOptions,
  logos: addonLogoMap,
  total,
}: {
  value: string;
  onPick: (addon: string) => void;
  options: { id: string; name: string; count: number }[];
  logos: Map<string, string | null>;
  total: number;
}) {
  const t = useT();
  const [filterOpen, setFilterOpen] = useState(false);
  useCloseOnBack(filterOpen, () => setFilterOpen(false));
  const filterLabel =
    filter === "all" ? t("All") : (addonOptions.find((o) => o.id === filter)?.name ?? t("All"));
  const filterLogo = filter === "all" ? null : (addonLogoMap.get(filter) ?? null);
  return (
    <div className="relative">
      <button
        aria-expanded={filterOpen}
        onClick={() => setFilterOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl bg-elevated/60 px-4 py-3 text-start text-[15px] font-medium text-ink ring-1 ring-edge-soft transition-colors hover:bg-elevated"
      >
        <div className="flex min-w-0 items-center gap-3">
          <CircleLogo
            addonId={filter === "all" ? null : filter}
            addonName={filterLabel}
            logo={filterLogo}
          />
          <span className="truncate">{filterLabel}</span>
        </div>
        <ChevronDown
          size={18}
          strokeWidth={2.2}
          className={`shrink-0 text-ink-muted transition-transform duration-200 ${
            filterOpen ? "rotate-180" : ""
          }`}
        />
      </button>
      {filterOpen && (
        <>
          <button
            type="button"
            aria-label={t("Close menu")}
            onClick={() => setFilterOpen(false)}
            className="fixed inset-0 z-10 cursor-default"
          />
          <div
            data-tv-focus-scope
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-2xl bg-elevated p-1.5 ring-1 ring-edge shadow-[0_18px_44px_-14px_rgba(0,0,0,0.7)]"
          >
            <TvMenuKeys onClose={() => setFilterOpen(false)} />
            <button
              aria-pressed={filter === "all"}
              data-tv-initial-focus={filter === "all" ? "" : undefined}
              onClick={() => {
                setFilter("all");
                setFilterOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-[14px] transition-colors hover:bg-raised ${
                filter === "all" ? "text-ink font-semibold" : "text-ink-muted"
              }`}
            >
              <CircleLogo addonId={null} addonName={t("All")} logo={null} />
              <span className="flex-1 truncate">{t("All sources")}</span>
              <span className="text-[12px] text-ink-muted">{total}</span>
            </button>
            {addonOptions.map((opt) => (
              <button
                key={opt.id}
                aria-pressed={filter === opt.id}
                data-tv-initial-focus={filter === opt.id ? "" : undefined}
                onClick={() => {
                  setFilter(opt.id);
                  setFilterOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-[14px] transition-colors hover:bg-raised ${
                  filter === opt.id ? "text-ink font-semibold" : "text-ink-muted"
                }`}
              >
                <CircleLogo
                  addonId={opt.id}
                  addonName={opt.name}
                  logo={addonLogoMap.get(opt.id) ?? null}
                />
                <span className="flex-1 truncate">{opt.name}</span>
                <span className="text-[12px] text-ink-muted">{opt.count}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function CircleLogo({
  addonId,
  addonName,
  logo,
}: {
  addonId: string | null;
  addonName: string;
  logo: string | null;
}) {
  const [remoteFailed, setRemoteFailed] = useState(false);
  if (addonId === null) {
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-elevated ring-1 ring-edge-soft">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
          <rect
            x="3"
            y="3"
            width="7"
            height="7"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="2"
            className="text-ink-muted"
          />
          <rect
            x="14"
            y="3"
            width="7"
            height="7"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="2"
            className="text-ink-muted"
          />
          <rect
            x="3"
            y="14"
            width="7"
            height="7"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="2"
            className="text-ink-muted"
          />
          <rect
            x="14"
            y="14"
            width="7"
            height="7"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="2"
            className="text-ink-muted"
          />
        </svg>
      </div>
    );
  }
  const bundled = addonLogoSrc(addonId, addonName);
  const src = !remoteFailed && logo ? logo : bundled;
  if (!src) {
    const initial = (addonName || "?").trim().charAt(0).toUpperCase();
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-elevated text-[13px] font-bold text-ink-muted ring-1 ring-edge-soft">
        {initial}
      </div>
    );
  }
  return (
    <div className="flex h-9 w-9 shrink-0 overflow-hidden rounded-full bg-canvas ring-1 ring-edge-soft">
      <img
        src={src}
        alt={addonName}
        title={addonName}
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover"
        onError={() => {
          if (!remoteFailed && bundled) setRemoteFailed(true);
        }}
      />
    </div>
  );
}
