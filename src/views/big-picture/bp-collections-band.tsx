import type { SceneItem, SceneRow } from "../home/scene-model";
import type { BpCollectionEntry } from "./use-bp-collection-feed";
import { useBpBandWindow } from "./use-bp-band-window";
import { pushBigPicture } from "@/lib/big-picture";
import { isTvBuild } from "@/lib/platform";
import { useSettings } from "@/lib/settings";
import {
  collectionSceneItem,
  collectionTemplate,
  BpCollectionCard,
  BpCollectionCardSkeleton,
} from "./bp-collection-card";
import { useBpT } from "./bp-i18n";
import { BpLeadTile, leadTileFace } from "./bp-lead-tile";
import { useBpCuratedRow } from "./use-bp-collection-feed";

const CELL = "clamp(230px, 19vw, 340px)";
const PLACEHOLDERS = 6;

const TRACK =
  "flex items-stretch gap-[clamp(11px,1vw,20px)] overflow-x-auto px-[var(--bp-gutter)] pt-[clamp(22px,2.6vh,40px)] pb-[60px] -mb-[38px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
const openCollection = (e: BpCollectionEntry) =>
  e.open.kind === "tmdb"
    ? pushBigPicture({
        kind: "tmdb-collection",
        collectionId: e.open.collectionId,
        name: e.open.name,
        image: e.open.image,
      })
    : undefined;
const openAll = () => pushBigPicture({ kind: "collections" });
const collectionBandTemplate = (item: SceneItem, loaded: boolean) =>
  collectionTemplate(item, loaded, CELL);

export function collectionShelf(
  entries: BpCollectionEntry[],
  t: ReturnType<typeof useBpT>,
  withLead = true,
): SceneRow {
  const title = t("Collections"),
    label = t("View all");
  const items = entries.map((entry) => {
    const item = collectionSceneItem(entry, t, openCollection);
    item.template = collectionBandTemplate;
    return item;
  });
  if (withLead)
    items.push({
      meta: { type: "movie", id: "bp-lead:collections", name: label },
      activate: openAll,
      template: () =>
        leadTileFace({
          label,
          action: title,
          restoreKey: "bp-lead:collections",
          width: CELL,
          ratio: "16 / 9",
          onSelect: openAll,
        }),
    });
  return { key: "collections", title, wide: true, ranked: false, trackClass: TRACK, items };
}

// BpCollectionsRow owns its own track, so the band is rebuilt here to seat the
// leading label tile as the first cell inside it.
export function BpCollectionsBand({ limit = 30 }: { limit?: number }) {
  const t = useBpT();
  const { settings } = useSettings();
  const prepare = isTvBuild();
  const { entries, settled, rowRef } = useBpCuratedRow(limit, prepare);
  const { end, track } = useBpBandWindow({
    row: "collections-band",
    count: entries.length,
    page: 6,
  });
  if (!settings.tmdbKey) return null;
  if (settled && entries.length === 0) return null;

  return (
    <section
      ref={rowRef}
      data-bp-row
      data-bp-row-key="collections-band"
      aria-label={t("Collections")}
      className="relative"
    >
      <div data-bp-scroll-x {...track} className={TRACK}>
        {entries.map((entry, i) => (
          <BpCollectionCard
            key={entry.key}
            prepared={i < end}
            eager={prepare && i < end}
            entry={entry}
            onOpen={openCollection}
            width={CELL}
          />
        ))}
        {!settled && entries.length === 0 && (
          <div aria-hidden className="flex shrink-0 gap-[clamp(11px,1vw,20px)]">
            {Array.from({ length: PLACEHOLDERS }).map((_, i) => (
              <div key={i} className="shrink-0" style={{ width: CELL }}>
                <BpCollectionCardSkeleton />
              </div>
            ))}
          </div>
        )}
        <BpLeadTile
          label={t("View all")}
          action={t("Collections")}
          restoreKey="bp-lead:collections"
          width={CELL}
          ratio="16 / 9"
          onSelect={openAll}
        />
      </div>
    </section>
  );
}
