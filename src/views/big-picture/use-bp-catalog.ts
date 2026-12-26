import { activeProfileId, whoIsThere } from "@/lib/active-profile-id";
import { effectiveTmdbLanguage } from "@/lib/providers/tmdb/tmdb-client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import type { HomeRow } from "@/views/home/home-types";
import {
  buildCinemetaRows,
  buildTmdbRows,
  buildTmdbSpecs,
  isStreamingServiceRow,
  mergeRows,
} from "@/views/home/home-rows";
import { isAnimeRow } from "@/views/anime";
import { installedAddonsOwner, subscribeInstalledAddons } from "@/lib/addon-store";
import { loadAddonRows } from "@/lib/addons";
import { applyHomeRowCustomization } from "@/lib/home-customization";
import {
  bpHomeCacheLoad,
  bpHomeCacheSave,
  peekBpHomeCache,
  type BpHomeSnapshot,
} from "./bp-home-cache";
import { useBpExtraRows } from "./use-bp-extra-rows";
import { useBpTop10Base } from "./bp-top10-feed";
import { useAuth } from "@/lib/auth";
import { useSettings } from "@/lib/settings";
import { useHideAnimeRows } from "@/lib/anime-hide";
import { recentFailures } from "@/lib/recent-failures";

export type BpCatalog = {
  rows: HomeRow[];
  hero: Meta[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
};

/**
 * Home as it was put together: first the rows everyone gets (`own` of them), behind them those of
 * the add-ons of `who`.
 */
type BpHome = BpHomeSnapshot & { own: number; who: string };

const EMPTY: BpHome = { rows: [], hero: [], own: 0, who: "" };
const NO_METAS: Meta[] = [];
/** The keys of Homes that miss something, for as long as they are kept before a new try. */
const partial = recentFailures();
/**
 * A Home that is not `whole` is drawn once more while it is rebuilt.
 * `standIn` is one from Cinemeta in place of TMDB's, `outdated` one of other add-ons.
 * `scope` and `started` tell what the rows everyone gets were asked with, and when.
 */
type Kept = {
  key: string;
  home: BpHome;
  standIn: boolean;
  whole: boolean;
  outdated?: boolean;
  scope: string;
  started: number;
};
let cache: Kept | null = null;

// Also while no Home is open, which would find the rows of add-ons that are gone.
subscribeInstalledAddons(() => {
  if (cache) cache = { ...cache, whole: false, outdated: true };
  partial.clear();
});

/** The rows everyone gets, without those of the add-ons. */
const general = ({ rows, hero, own }: BpHome): BpHomeSnapshot => ({
  rows: rows.slice(0, own),
  hero,
});
const ofLastTime = (snap: BpHomeSnapshot): BpHome => ({ ...snap, own: snap.rows.length, who: "" });

/** For the next start. Once Home stands: it is a lot to write, and three parts of the shell ask. */
const SAVE_AFTER_MS = 5_000;
let saving: ReturnType<typeof setTimeout> | undefined;
function saveSoon(): void {
  clearTimeout(saving);
  saving = setTimeout(() => {
    // Keep configured addon endpoints and account-specific rows in memory only.
    if (cache) void bpHomeCacheSave(cache.key, general(cache.home));
  }, SAVE_AFTER_MS);
}

// Never persist this scope in the Home snapshot. It includes the TMDB
// credentials and is only used for the current session's live results.
export function bpTmdbScope(settings: ReturnType<typeof useSettings>["settings"]) {
  return JSON.stringify([
    activeProfileId(),
    settings.tmdbKey,
    settings.hideContent.adult,
    settings.region,
    settings.translateTitles,
    effectiveTmdbLanguage(),
  ]);
}

export function recentBpHomeRows(scope: string) {
  if (!cache || cache.scope !== scope || Date.now() - cache.started > 5 * 60_000) return [];
  return general(cache.home).rows;
}

export function useBpCatalog(): BpCatalog {
  const { authKey } = useAuth();
  const { settings } = useSettings();
  const extra = useBpExtraRows();

  const key = JSON.stringify([
    activeProfileId(),
    settings.tmdbKey ? "tmdb" : "cinemeta",
    settings.homeMode,
    settings.hideContent.adult,
    settings.homeShowAllAddonRows,
    settings.region,
    settings.translateTitles,
    effectiveTmdbLanguage(),
  ]);

  const [changes, setChanges] = useState(0);
  useEffect(() => subscribeInstalledAddons(() => setChanges((n) => n + 1)), []);
  // Whose add-ons: those of the profile, and those of its account.
  const profile = whoIsThere();
  const who = useMemo(
    () => JSON.stringify([profile, installedAddonsOwner(), authKey]),
    [profile, changes, authKey],
  );

  const primed = cache?.key === key ? cache.home : null;
  const [result, setResult] = useState(() => {
    const last = primed ? null : peekBpHomeCache(key);
    return { key, home: primed ?? (last && ofLastTime(last)) };
  });
  const home = result.key === key ? result.home : primed;
  const built = useMemo(
    () => (!home ? EMPTY : home.who === who ? home : general(home)),
    [home, who],
  );
  const [loading, setLoading] = useState(!home);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const setHome = (home: BpHome) => setResult({ key, home });
    setFailed(false);
    const request = `${key}:${who}`;
    const held = cache?.key === key ? cache : null;
    if (held) {
      setHome(held.home);
      setLoading(false);
      if ((held.whole && held.home.who === who) || partial.has(request)) return;
    }
    const scope = bpTmdbScope(settings);
    const started = Date.now();
    let alive = true;
    let live = !!held;
    let snapshot = home?.own && !held ? general(home) : null;
    setLoading(!held && !snapshot);

    // Last session's shelves, drawn while this session's are still in flight.
    // A television kills the process between sessions, so the module cache
    // above is always cold on the boot that matters and the viewer used to
    // watch an empty screen for twenty seconds. Never allowed to land on top
    // of a live build that already finished.
    void bpHomeCacheLoad(key).then((snap) => {
      if (!alive || live || snapshot || !snap) return;
      snapshot = snap;
      setFailed(false);
      setHome(ofLastTime(snap));
      setLoading(false);
    });

    (async () => {
      try {
        const classic = settings.homeMode === "classic";
        const fromTmdb = !classic && !!settings.tmdbKey;
        const nothing: BpHomeSnapshot & { failed: number; missing?: number } = {
          ...EMPTY,
          failed: 1,
        };
        let base = nothing;
        if (fromTmdb) base = await buildTmdbRows(settings).catch(() => nothing);
        const fellBack = fromTmdb && base.rows.length === 0;
        if (base.rows.length === 0) base = await buildCinemetaRows().catch(() => nothing);
        if (!alive) return;

        const empty = base.rows.length === 0;
        // What is on screen is worth more than a poorer Home.
        const richer =
          held &&
          (empty ||
            (fellBack && !held.standIn) ||
            (fellBack === held.standIn && base.rows.length < held.home.own))
            ? held
            : null;
        const { rows: own, hero } = richer ? general(richer.home) : base;
        const homeWith = (rows: HomeRow[]) => ({ rows, hero, own: own.length, who });
        const keep = (rows: HomeRow[], whole: boolean) => {
          live = true;
          cache = {
            key,
            home: homeWith(rows),
            standIn: richer?.standIn ?? fellBack,
            whole,
            scope: richer?.scope ?? scope,
            started: richer?.started ?? started,
          };
          setHome(cache.home);
          saveSoon();
        };
        // Whoever leaves before the add-ons have answered gets their rows next time.
        if (!empty && !held) keep(own, false);
        // With nothing to show yet, the add-ons may still have something.
        if (own.length > 0) setLoading(false);

        const dedup = classic ? false : !settings.homeShowAllAddonRows;
        let unanswered = 0;
        const addons = await loadAddonRows(authKey, {
          dedup,
          onFailed: (count) => {
            unanswered = count;
          },
        }).catch(() => null);
        if (!alive) return;
        const complete = !!addons && unanswered === 0;
        // A row that is empty at the second try as well is taken for empty.
        const whole =
          complete && !richer && !fellBack && base.failed === 0 && (!base.missing || !!held);
        if (whole) partial.answered(request);
        else partial.add(request);
        // Nor is it given up for one that lacks some of its add-ons.
        if (!complete && held?.home.who === who && !held.outdated) return;
        const usable = classic
          ? (addons ?? [])
          : (addons ?? []).filter((a) => !isAnimeRow(a) && !isStreamingServiceRow(a.name));
        // The snapshot may have arrived while the add-ons were loading. Keep it off the live cache.
        if (!own.length && snapshot) {
          const rows = mergeRows(snapshot.rows, usable, { dedup });
          setHome({ rows, hero: snapshot.hero, own: snapshot.rows.length, who });
          return;
        }
        const rows = mergeRows(own, usable, { dedup });
        setFailed(rows.length === 0);
        setLoading(false);
        if (own.length > 0) keep(rows, whole);
        else if (usable.length > 0) {
          live = true;
          setHome(homeWith(rows));
        }
      } catch {
        if (alive) {
          setFailed(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      alive = false;
    };
  }, [key, who, changes, attempt]);

  // Somebody asks for it: the pause after a miss does not count.
  const retry = useCallback(() => {
    partial.clear();
    setAttempt((n) => n + 1);
  }, []);

  const specs = useMemo(
    () =>
      settings.tmdbKey
        ? new Map(buildTmdbSpecs(settings).map((spec) => [spec.key, spec.fetcher]))
        : null,
    [settings.tmdbKey, settings.region],
  );
  const ordered = useMemo(() => {
    const seen = new Set<string>();
    const all: HomeRow[] = [];
    for (const row of [...extra.before, ...built.rows, ...extra.after]) {
      if (seen.has(row.key)) continue;
      seen.add(row.key);
      const fetcher = !row.fetcher && row.hasMore ? specs?.get(row.key) : undefined;
      all.push(fetcher ? { ...row, fetcher } : row);
    }
    return applyHomeRowCustomization(all, settings.homeRows, false);
  }, [extra.before, extra.after, built.rows, settings.homeRows, specs]);

  const rows = useHideAnimeRows(ordered);
  // Desktop takes its top ten off the first home row (views/home.tsx). Nothing in
  // the TV shell ever did, so isTop10 was permanently false and the top-ten mark
  // could not appear on Home however the user had it set. Keyed on the ids so a
  // late addon merge does not hand the store a new array of the same titles.
  const lead = rows[0]?.metas.slice(0, 10) ?? NO_METAS;
  const leadKey = lead.map((m) => m.id).join("|");
  const top10 = useMemo(() => lead, [leadKey]);
  useBpTop10Base(top10);

  return { rows, hero: built.hero, loading, failed, retry };
}
