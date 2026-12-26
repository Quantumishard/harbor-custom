import { useEffect } from "react";
import { useLocalDay } from "@/hooks/use-local-day";
import { popBigPicture } from "@/lib/big-picture";
import { CHRISTMAS_ROWS, christmasHomeRows, christmasPick, daysToChristmas } from "@/lib/christmas";
import type { Meta } from "@/lib/cinemeta";
import { useSettings } from "@/lib/settings";
import { BP_ACTION_RING, BP_ACTION_SOLID } from "./bp-action-style";
import { BpCatalogPage } from "./bp-catalog-page";
import { useBpT } from "./bp-i18n";
import { BpRow } from "./bp-row";
import { BpSceneCatalog } from "./bp-scene-catalog";
import { bpRailSignature } from "./use-bp-row-layout";

const ranks = new Set<string>();

export default function BpChristmas({ onSelect }: { onSelect: (meta: Meta) => void }) {
  const t = useBpT();
  const day = useLocalDay(true);
  const { settings } = useSettings();
  const enabled = christmasHomeRows(day, settings.christmasBanner).length > 0;
  useEffect(() => {
    if (!enabled) popBigPicture();
  }, [enabled]);
  if (!enabled) return null;

  const pick = christmasPick(day);
  const count = daysToChristmas(day);
  const heading =
    count === null
      ? t("christmas.pick.eyebrow")
      : count === 0
        ? t("Merry Christmas")
        : t(count === 1 ? "{count} day to Christmas" : "{count} days to Christmas", { count });
  const rows = CHRISTMAS_ROWS.map(({ id, title, metas }) => ({
    key: id,
    name: t(title),
    metas,
  }));
  const leads = new Map(rows.map(({ key, name }) => [key, { rowKey: key, title: name }]));
  return (
    <BpCatalogPage
      routeKey="christmas"
      signature={bpRailSignature(rows.map((row) => row.key))}
      entries={rows.map(({ key, name, metas }) => ({
        key,
        node: <BpRow title={name} metas={metas} lead={leads.get(key)} onSelect={onSelect} />,
      }))}
      hero={() => (
        <div className="px-[var(--bp-gutter)] pt-[var(--bp-page-top)] pb-[4vh]">
          <button
            type="button"
            data-bp-focusable
            data-bp-autofocus="true"
            data-bp-restore-key="christmas-pick"
            onClick={() => onSelect(pick)}
            className={`flex max-w-full items-center gap-[3vw] overflow-hidden text-start ${BP_ACTION_SOLID} ${BP_ACTION_RING}`}
          >
            <img src={pick.background} alt="" className="h-[21vh] w-[37vh] object-cover" />
            <span className="min-w-0 pe-[4vw]">
              <span className="block text-[2.4vh]">{heading}</span>
              <span className="line-clamp-2 font-display text-[4.5vh] leading-tight">
                {pick.name}
              </span>
            </span>
          </button>
        </div>
      )}
      renderRail={(rail) => (
        <BpSceneCatalog
          catalog="christmas"
          rows={rows}
          leads={leads}
          ranks={ranks}
          onSelect={onSelect}
        >
          {rail}
        </BpSceneCatalog>
      )}
    />
  );
}
