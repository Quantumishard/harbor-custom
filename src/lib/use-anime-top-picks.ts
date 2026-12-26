import { useEffect, useMemo, useRef, useState } from "react";
import { activeScopedProfileId } from "@/lib/active-profile-id";
import { adultContentHidden, isAdultAnime } from "@/lib/addons-store/adult-filter";
import { enrichAnimeCountry } from "@/lib/anime-filter";
import { isTvBuild } from "@/lib/platform";
import type { Meta } from "@/lib/cinemeta";
import { subscribe as subscribeTaste } from "@/lib/discover/store";
import { getDownvotedIds, getUpvotedIds, subscribePrefs } from "@/lib/feed/preferences";
import { recentlyPlayed, subscribePlayback, watchTitleKey } from "@/lib/playback-history";
import {
  animeFranchiseKey,
  jikanByGenre,
  jikanNewReleases,
  jikanTopAiring,
  jikanTopAnime,
  jikanTopPopular,
  stripFranchiseSuffix,
} from "@/lib/providers/jikan";
import { kitsuRelated, parseKitsuId } from "@/lib/providers/kitsu";
import type { LibraryItem } from "@/lib/stremio";
import { malIdForItem } from "@/lib/use-watch-history-recs";
import {
  animeSeedGenres,
  buildExclusion,
  dayIndex,
  finishedFranchises,
  pageFor,
  rankPicks,
  recordShownPicks,
  scorePick,
  visitPickLists,
  type PickEntry,
  type PickSource,
} from "@/lib/anime-top-picks-utils";

const CAP = 24;
const SEQUEL_ROLES = new Set(["sequel", "side_story", "parent_story", "spinoff", "spin_off"]);
const VISIT_KEY = "harbor.anime.toppicks.visit.v1";
const CACHE_KEY = "harbor.anime.toppicks.cache.v2";
/** The library and the recommendations may come this much later than the first picks. */
const SETTLE_MS = 15_000;
/** What else is on the page does not wait longer than this for the picks. */
const PATIENCE_MS = 2_000;

function nextVisit(): number {
  try {
    const cur = Number(localStorage.getItem(VISIT_KEY) ?? "0");
    const next = (Number.isFinite(cur) ? cur : 0) + 1;
    localStorage.setItem(VISIT_KEY, String(next));
    return next;
  } catch {
    return Math.floor(Math.random() * 1000);
  }
}

/** The row as it was last seen, for Back: a page that was left is unmounted after some seconds. */
let lastRow: { person: string; picks: Meta[] } | null = null;

function stillWanted(picks: Meta[]): Meta[] {
  const watched = recentlyPlayed();
  const blocked = new Set<string>([...getDownvotedIds(), ...getUpvotedIds()]);
  const hideAdult = adultContentHidden();
  return picks
    .filter((m) => m && typeof m.id === "string" && typeof m.name === "string")
    .filter((m) => !blocked.has(m.id) && !(hideAdult && isAdultAnime(m)))
    .filter((m) => !watched.ids.has(m.id) && !watched.titles.has(watchTitleKey(m.name)))
    .slice(0, CAP);
}

function readCachedPicks(): Meta[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const { profile, picks } = JSON.parse(raw) as { profile?: string; picks?: Meta[] };
    if (profile !== activeScopedProfileId() || !Array.isArray(picks)) return [];
    return stillWanted(picks);
  } catch {
    return [];
  }
}

function writeCachedPicks(metas: Meta[]): void {
  try {
    const picks = metas.slice(0, CAP);
    localStorage.setItem(CACHE_KEY, JSON.stringify({ profile: activeScopedProfileId(), picks }));
  } catch {}
}

function recordShown(metas: Meta[]): void {
  recordShownPicks(metas.map((m) => animeFranchiseKey(m.name)));
}

function cleanName(m: Meta): Meta {
  const name = stripFranchiseSuffix(m.name);
  return name === m.name ? m : { ...m, name };
}

async function sequelMetas(seeds: LibraryItem[]): Promise<Meta[]> {
  const lists = await Promise.all(
    seeds.slice(0, 6).map(async (item) => {
      try {
        const malId = await malIdForItem(item);
        if (!malId) return [] as Meta[];
        const kitsuId = parseKitsuId(item._id);
        if (kitsuId == null) return [] as Meta[];
        const related = await kitsuRelated(kitsuId);
        return related.filter((rel) => SEQUEL_ROLES.has(rel.role)).map((rel) => rel.meta);
      } catch {
        return [] as Meta[];
      }
    }),
  );
  return lists.flat();
}

/**
 * The picks a page shows stay as they are while it is in front: a fresh ranking only fills missing
 * places at the end. It is shown with the next visit; Back shows the row as one left it.
 */
export function useAnimeTopPicks(input: {
  libItems: LibraryItem[];
  continueWatching: LibraryItem[];
  heroMetas: Meta[];
  watchHistoryRecs: Meta[];
  favoriteGenres: number[];
  /** The page is shown again by Back. */
  returning?: boolean;
}): {
  picks: Meta[];
  /** The first ranking is over: what is missing now does not come. */
  ended: boolean;
  /** The picks may still come soon, so that rows which leave them out can wait. */
  pending: boolean;
} {
  const { libItems, continueWatching, heroMetas, watchHistoryRecs, favoriteGenres } = input;
  const { returning = false } = input;
  const profile = activeScopedProfileId();
  // Other genres or another profile: what was picked for the last ones goes at once.
  const personKey = `${profile}|${favoriteGenres.join(",")}`;
  const [picks, setPicks] = useState<Meta[]>(() => {
    const row = returning && lastRow?.person === personKey ? stillWanted(lastRow.picks) : [];
    return row.length > 0 ? row : readCachedPicks();
  });
  const [endedFor, setEndedFor] = useState<string | null>(null);
  const [patient, setPatient] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setPatient(false), PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const [version, setVersion] = useState(0);
  const [seed] = useState(() => dayIndex() * 1000 + nextVisit());
  const picksRef = useRef(picks);
  picksRef.current = picks;

  useEffect(() => recordShown(picksRef.current), []);

  useEffect(() => {
    let timer = 0;
    const bump = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => setVersion((v) => v + 1), 600);
    };
    const dropWatched = () => {
      const watched = recentlyPlayed();
      if (watched.ids.size === 0 && watched.titles.size === 0) return;
      setPicks((prev) => {
        const next = prev.filter(
          (m) => !watched.ids.has(m.id) && !watched.titles.has(watchTitleKey(m.name)),
        );
        return next.length === prev.length ? prev : next;
      });
    };
    const offTaste = subscribeTaste(bump);
    const offPlayback = subscribePlayback(() => {
      dropWatched();
      bump();
    });
    const offPrefs = subscribePrefs(() => {
      const blocked = new Set<string>([...getDownvotedIds(), ...getUpvotedIds()]);
      setPicks((prev) => prev.filter((m) => !blocked.has(m.id)));
      bump();
    });
    return () => {
      clearTimeout(timer);
      offTaste();
      offPlayback();
      offPrefs();
    };
  }, []);

  const { seeds, franchises } = useMemo(() => finishedFranchises(libItems), [libItems]);
  const finishedKey = seeds.map((s) => s._id).join(",");
  const cwKey = continueWatching.map((i) => i._id).join(",");
  const recsKey = watchHistoryRecs.map((m) => m.id).join(",");
  const pickedFor = useRef(personKey);
  const listsKey = `${finishedKey}|${recsKey}`;
  const pickedFrom = useRef(listsKey);
  const settledAt = useRef<number | null>(null);
  settledAt.current ??= picks.length > 0 ? 0 : performance.now() + SETTLE_MS;

  const shownTo = useRef(profile);
  useEffect(() => {
    if (shownTo.current === profile) return;
    shownTo.current = profile;
    settledAt.current = performance.now() + SETTLE_MS;
    setPicks(readCachedPicks());
  }, [profile]);

  useEffect(() => {
    lastRow = { person: pickedFor.current, picks };
  }, [picks]);

  useEffect(() => {
    let cancelled = false;
    const early = performance.now() < settledAt.current!;
    const refresh = async () => {
      const genres = animeSeedGenres(favoriteGenres);
      const pageSeed = dayIndex();
      const [airing, fresh, ...genreLists] = await Promise.all([
        jikanTopAiring(pageFor("airing", pageSeed)).catch(() => [] as Meta[]),
        jikanNewReleases(pageFor("new", pageSeed)).catch(() => [] as Meta[]),
        ...genres.map((id) =>
          jikanByGenre(id, pageFor(`g${id}`, pageSeed)).catch(() => [] as Meta[]),
        ),
      ]);
      if (cancelled) return;
      const recs = watchHistoryRecs;

      const { skip } = buildExclusion({ heroMetas, continueWatching, finished: franchises });
      const byFranchise = new Map<string, PickEntry>();
      const add = (m: Meta, source: PickSource, idx = 0, len = 0) => {
        const fk = animeFranchiseKey(m.name);
        if (skip(m, fk)) return;
        const s = scorePick(m, source, idx, len);
        const existing = byFranchise.get(fk);
        if (existing) existing.score += s;
        else byFranchise.set(fk, { meta: cleanName(m), score: s });
      };

      const visit = (groups: [PickSource, Meta[][]][]) =>
        visitPickLists(groups, add, () => cancelled, isTvBuild() ? 4 : Infinity);
      await visit([
        ["rec", [recs]],
        ["genre", genreLists],
        ["new", [fresh]],
        ["airing", [airing]],
      ]);
      if (cancelled) return;

      // With their countries: a page that hides some would take titles out again.
      const rank = () => enrichAnimeCountry(rankPicks(byFranchise, seed, CAP));
      const showFirst = async () => {
        if (picksRef.current.length > 0 || byFranchise.size === 0) return;
        const first = await rank();
        if (cancelled || picksRef.current.length > 0) return;
        pickedFor.current = personKey;
        pickedFrom.current = listsKey;
        setPicks(first);
        recordShown(first);
      };
      await showFirst();
      if (cancelled) return;

      const sequels = await sequelMetas(seeds);
      if (cancelled) return;
      for (let i = 0; i < sequels.length; i++) add(sequels[i], "sequel");

      await showFirst();

      let page = 2;
      while (byFranchise.size < CAP && page <= 5) {
        if (cancelled) return;
        const more = await Promise.all([
          ...genres.map((id) => jikanByGenre(id, page).catch(() => [] as Meta[])),
          page === 2 ? jikanTopAnime(1).catch(() => [] as Meta[]) : Promise.resolve([]),
          page === 3 ? jikanTopPopular(1).catch(() => [] as Meta[]) : Promise.resolve([]),
        ]);
        if (cancelled) return;
        await visit(more.map((list) => ["top", [list]]));
        if (cancelled) return;
        page++;
      }

      if (byFranchise.size < CAP) {
        const floor = await jikanTopAiring(1).catch(() => [] as Meta[]);
        if (cancelled) return;
        const watched = recentlyPlayed();
        for (const m of floor) {
          if (byFranchise.size >= CAP) break;
          const fk = animeFranchiseKey(m.name);
          if (byFranchise.has(fk)) continue;
          if (watched.ids.has(m.id) || watched.titles.has(watchTitleKey(m.name))) continue;
          byFranchise.set(fk, { meta: cleanName(m), score: scorePick(m, "airing") });
        }
      }

      const ranked = await rank();
      if (cancelled) return;
      setEndedFor(personKey);
      if (ranked.length === 0) return;
      writeCachedPicks(ranked);
      const other = pickedFor.current !== personKey || (early && pickedFrom.current !== listsKey);
      const shown = other ? [] : picksRef.current;
      pickedFor.current = personKey;
      pickedFrom.current = listsKey;
      const there = new Set(shown.map((m) => animeFranchiseKey(m.name)));
      const added = ranked
        .filter((m) => !there.has(animeFranchiseKey(m.name)))
        .slice(0, CAP - shown.length);
      if (added.length === 0) return;
      setPicks([...shown, ...added]);
      recordShown(added);
    };
    const start = () => {
      if (cancelled) return;
      refresh().catch(() => {
        if (!cancelled) setEndedFor(personKey);
      });
    };
    // A cache hit already populated the first shelf. Cached providers
    // can also resolve in microtasks, spending the entire first frame on
    // ranking a replacement before the cached picks have even painted.
    let idle: number | undefined;
    if (isTvBuild() && picksRef.current.length && typeof requestIdleCallback === "function") {
      idle = requestIdleCallback(start, { timeout: 700 });
    } else start();
    return () => {
      cancelled = true;
      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [version, finishedKey, cwKey, recsKey, personKey]);

  const ended = endedFor === personKey;
  return { picks, ended, pending: patient && !ended };
}
