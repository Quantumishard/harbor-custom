import { useMemo } from "react";
import nytLogo from "@/assets/awards/nyt-logo.svg";
import { CuratedCardBadge, curatedBadgeFace } from "@/components/curated-card-badge";
import { FeedShelf } from "./feed-shelf";
import { PickCard } from "@/components/pick-card";
import { useT } from "@/lib/i18n";
import { cardBadge, curatedList, itemMeta } from "@/lib/curated/registry";
import type { CuratedList, ListBrand } from "@/lib/curated/types";
import { useView } from "@/lib/view";
import { Row, usePosterRow } from "./row";

const BRAND_MARK: Record<ListBrand, { src: string; alt: string; height: number }> = {
  nyt: { src: nytLogo, alt: "The New York Times", height: 13 },
};

function ListHeading({ list, label }: { list: CuratedList; label: string }) {
  const mark = list.brand ? BRAND_MARK[list.brand] : undefined;
  if (!mark) return <>{label}</>;
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <img
        src={mark.src}
        alt={mark.alt}
        style={{ height: mark.height }}
        className="w-auto shrink-0 opacity-80 dark:invert"
        draggable={false}
      />
      <span className="truncate">{label}</span>
    </span>
  );
}

export function CuratedListRow({ listId, title }: { listId: string; title?: string }) {
  const t = useT();
  const { openCuratedList } = useView();
  const sizing = usePosterRow(180);
  const list = curatedList(listId);
  const cards = useMemo(
    () => (list ? list.head.map((item) => ({ item, meta: itemMeta(list, item) })) : []),
    [list],
  );
  const items = useMemo(() => cards.map(({ meta }) => meta), [cards]);
  const badge = useMemo(() => {
    if (!list) return;
    const labels = new Map(cards.map(({ meta, item }) => [meta.id, cardBadge(list, item)]));
    return (meta: (typeof items)[number]) => {
      const label = labels.get(meta.id);
      if (!label) return;
      const face = curatedBadgeFace(label, sizing.shape);
      if (face) return { face, key: label };
    };
  }, [cards, list, sizing.shape]);

  if (!list || cards.length === 0) return null;
  const label = title ?? t(list.title);
  const heading = <ListHeading list={list} label={label} />;
  const scrollKey = `discover:list:${list.id}`;
  const onViewAll = () => openCuratedList(list.id);
  return (
    <FeedShelf
      shelf={{ id: list.id, title: label }}
      heading={heading}
      scrollKey={scrollKey}
      onViewAll={onViewAll}
      min={sizing.min}
      badge={badge}
      items={items}
      fallback={() => (
        <Row title={heading} {...sizing} scrollKey={scrollKey} onViewAll={onViewAll}>
          {cards.map(({ item, meta }) => (
            <span key={meta.id} className="relative block min-w-0">
              <PickCard
                meta={meta}
                curatedBadgeAtTopStart={
                  sizing.shape === "landscape" && cardBadge(list, item) != null
                }
              />
              <CuratedCardBadge list={list} item={item} shape={sizing.shape} />
            </span>
          ))}
        </Row>
      )}
    />
  );
}
