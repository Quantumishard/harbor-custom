import { addonResourceUrl } from "@/lib/addon-url";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadAddonCatalogPage, type AddonCatalogCursor, type CatalogDef } from "@/lib/addons";
import { fetchManifestAt, loadInstalled } from "@/lib/addon-store";
import type { Meta } from "@/lib/cinemeta";
import { useBpEntryState } from "../bp-view-state";
import { bpAddonBase, bpCursorFor, bpUsableCatalogs } from "./bp-addon-entries";

export type BpAddonCatalog = {
  key: string;
  name: string;
  type: string;
  cursor: AddonCatalogCursor;
};

function toCatalogs(base: string, defs: CatalogDef[]): BpAddonCatalog[] {
  const out: BpAddonCatalog[] = [];
  for (const def of defs) {
    const cursor = bpCursorFor(base, [def]);
    if (!cursor) continue;
    out.push({ key: `${def.type}:${def.id}`, name: def.name, type: def.type, cursor });
  }
  return out;
}

function localCatalogs(base: string): BpAddonCatalog[] {
  try {
    const hit = loadInstalled().find((a) => bpAddonBase(a.transportUrl) === base);
    return hit ? toCatalogs(base, bpUsableCatalogs(hit.manifest)) : [];
  } catch {
    return [];
  }
}

/**
 * The install list is a synchronous localStorage read, so a normal open paints
 * its chips in frame 0. The fetch is only for the case slimManifest already
 * documents: a quota strip leaves the entry with no manifest at all, and
 * without it this page would be permanently empty rather than one GET slow.
 */
export function useBpAddonCatalogs(base: string): {
  catalogs: BpAddonCatalog[];
  loading: boolean;
  manifestError: boolean;
  retry: () => void;
} {
  const seed = useMemo(() => localCatalogs(base), [base]);
  const [result, setResult] = useState<{
    base: string;
    catalogs: BpAddonCatalog[];
    failed: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (seed.length > 0) return;
    setResult(null);
    let alive = true;
    void fetchManifestAt(addonResourceUrl(base, "manifest.json"))
      .then((manifest) => {
        if (!alive) return;
        const catalogs = toCatalogs(base, bpUsableCatalogs(manifest));
        setResult({ base, catalogs, failed: false });
      })
      .catch(() => {
        if (alive) setResult({ base, catalogs: [], failed: true });
      });
    return () => {
      alive = false;
    };
  }, [base, seed, attempt]);

  const fetched = result?.base === base ? result : null;
  return {
    catalogs: seed.length ? seed : (fetched?.catalogs ?? []),
    loading: !seed.length && !fetched,
    manifestError: !seed.length && !!fetched?.failed,
    retry: () => setAttempt((n) => n + 1),
  };
}

function requestPage(cursor: AddonCatalogCursor, offset: number) {
  const { base, type, id, extras } = cursor;
  return loadAddonCatalogPage(base, type, id, offset, extras).catch(() => ({
    metas: [],
    failed: true,
  }));
}

type CatalogPage = {
  key: string;
  metas: Meta[];
  failed: boolean;
  offset: number;
  done: boolean;
};

export function useBpAddonFeed(cursor: AddonCatalogCursor | undefined): {
  metas: Meta[];
  loading: boolean;
  done: boolean;
  failed: boolean;
  retry: () => void;
  loadMore: () => void;
} {
  const key = cursor ? `${cursor.base}|${cursor.type}|${cursor.id}` : "";
  const [saved, setSaved] = useBpEntryState<CatalogPage | null>("addonFeed", null);
  const page = saved?.key === key ? saved : null;
  const busy = useRef<CatalogPage | null>(null);
  useEffect(() => {
    if (!cursor || page) return;
    let alive = true;
    void requestPage(cursor, 0).then(({ metas, failed }) => {
      if (!alive) return;
      setSaved({ key, metas, offset: metas.length, failed, done: !failed && !metas.length });
    });
    return () => {
      alive = false;
    };
  }, [key, !!page, setSaved]);

  const loadMore = (retry = false) => {
    if (!cursor || !page || busy.current === page || page.done || (page.failed && !retry)) return;
    if (retry && page.offset === 0) {
      setSaved(null);
      return;
    }
    busy.current = page;
    void requestPage(cursor, page.offset)
      .then(({ metas: items, failed }) => {
        setSaved((current) => {
          if (current !== page) return current;
          if (failed) return { ...page, failed: true };
          const seen = new Set(page.metas.map((m) => m.id));
          const added = items.filter((m) => {
            if (!m.id || seen.has(m.id)) return false;
            seen.add(m.id);
            return true;
          });
          return {
            ...page,
            metas: page.metas.concat(added),
            offset: page.offset + items.length,
            failed: false,
            done: !added.length,
          };
        });
      })
      .finally(() => {
        if (busy.current === page) busy.current = null;
      });
  };

  return {
    metas: page?.metas ?? [],
    loading: !!cursor && !page,
    done: !!page?.done,
    failed: !!page?.failed,
    retry: () => loadMore(true),
    loadMore: () => loadMore(),
  };
}
