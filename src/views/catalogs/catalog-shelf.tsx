import { useEffect, useRef, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import { AnimeRowStatus } from "../anime/anime-row-status";
import { FeedShelf } from "@/components/feed-shelf";
import { useHideAnimeMetas } from "@/lib/anime-hide";
import { browseFetcher, catalogTypeLabelKey, type BrowseCatalog } from "@/lib/catalog-browse";
import { useView } from "@/lib/view";
import { useT } from "@/lib/i18n";

export function CatalogShelf({ catalog }: { catalog: BrowseCatalog }) {
  const { openGrid } = useView();
  const t = useT();
  const typeLabelKey = catalogTypeLabelKey(catalog.type);
  const [items, setItems] = useState<Meta[] | null>(null);
  const [failed, setFailed] = useState(false);
  const pagination = useRef<{
    fetchPage: ReturnType<typeof browseFetcher>;
    page: number;
    offset: number;
    items: Meta[];
    loading: boolean;
    failed: boolean;
  } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setItems(null);
    setFailed(false);
    const el = ref.current;
    if (!el) return;
    // A viewport observer is clipped by the inner overflow container
    // before its margin is applied. Give each shelf a real fetch runway.
    const root = el.closest("[data-catalog-page]");
    const tv = !!root?.closest("[data-harbor-webos]");
    let observing = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!observing || !entries.some((e) => e.isIntersecting)) return;
        observing = false;
        io.disconnect();
        pagination.current = {
          fetchPage: browseFetcher(catalog, null, { reportFailure: true }),
          page: 0,
          offset: 0,
          items: [],
          loading: false,
          failed: false,
        };
        loadMore();
      },
      { root, rootMargin: tv ? "4400px 0px" : "700px 0px" },
    );
    io.observe(el);
    return () => {
      observing = false;
      io.disconnect();
      pagination.current = null;
    };
  }, [catalog.key]);

  function loadMore(retry = false) {
    const shelf = pagination.current;
    if (!shelf || shelf.loading || (shelf.failed && !retry)) return;
    shelf.failed = false;
    setFailed(false);
    const next = shelf.page + 1;
    shelf.loading = true;
    return shelf
      .fetchPage(next, shelf.offset || undefined)
      .then((list) => {
        if (pagination.current !== shelf) return;
        if (next === 1) {
          shelf.items = list;
          shelf.page = next;
          shelf.offset = list.length;
          setItems(list);
          return;
        }
        if (!list.length) return;
        shelf.page = next;
        // The provider cursor counts every entry, including duplicates hidden by the shelf.
        shelf.offset += list.length;
        const seen = new Set(shelf.items.map((m) => m.id));
        const fresh = list.filter((m) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        });
        if (fresh.length === 0) return;
        shelf.items = [...shelf.items, ...fresh];
        setItems(shelf.items);
      })
      .catch(() => {
        if (pagination.current !== shelf) return;
        shelf.failed = true;
        setFailed(true);
      })
      .finally(() => {
        shelf.loading = false;
      });
  }

  const shownItems = useHideAnimeMetas(items ?? []);
  if (items !== null && shownItems.length === 0) return null;

  const status = failed && <AnimeRowStatus title={catalog.name} onRetry={() => loadMore(true)} />;
  if (failed && items === null) return <div ref={ref}>{status}</div>;

  return (
    <div ref={ref}>
      <FeedShelf
        shelf={{
          id: catalog.key,
          title: catalog.name,
          kicker: typeLabelKey ? t(typeLabelKey) : catalog.type,
        }}
        items={items === null ? null : shownItems}
        onEndReached={() => loadMore()}
        scrollKey={`catalogs:${catalog.key}`}
        onViewAll={() =>
          openGrid({
            title: catalog.name,
            naturalCatalog: catalog.naturalFilterSupported ? catalog : undefined,
            fetcher: browseFetcher(catalog, null),
            initial: items ?? undefined,
            filter:
              catalog.genres.length > 0
                ? {
                    label: t("Filter"),
                    options: [
                      {
                        value: "",
                        label: t("All genres"),
                        fetcher: browseFetcher(catalog, null),
                        initial: items ?? undefined,
                      },
                      ...catalog.genres.map((genre) => ({
                        value: genre,
                        label: genre,
                        fetcher: browseFetcher(catalog, genre),
                      })),
                    ],
                  }
                : undefined,
          })
        }
      />
      {status}
    </div>
  );
}
