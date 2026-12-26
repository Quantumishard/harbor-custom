import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { ReactNode } from "react";
import { json } from "./helpers/flaky-service.ts";
import { openHarbor, openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { click, later, settle } from "./helpers/window-keys.tsx";

const { useAuth } = await import("@/lib/auth");
const { useContinueWatching } = await import("@/lib/continue-watching");
const { listLocalCw } = await import("@/lib/local-cw");
const { applyRemoteWatched } = await import("@/lib/manual-watched");
const { setActiveNuvioProfile } = await import("@/lib/nuvio/nuvio-profiles");
const { pullWatchProgressFromNuvio } = await import("@/lib/nuvio/nuvio-sync");
const { useProfiles } = await import("@/lib/profiles");
const { RemoteHostMount } = await import("@/lib/remote/host-mount");
const { buildRemoteSnapshot } = await import("@/lib/remote/session");
const { readResumeMs } = await import("@/lib/resume");
const { stremioSessionKey } = await import("@/lib/stremio-session");
const { encodeWatchedEpisodes } = await import("@/lib/stremio-watched");
const trakt = await import("@/lib/trakt/session");
const { watchlistAllIds } = await import("@/lib/watchlist");
const { refreshWatchlistAggregates, WatchlistSync } = await import("@/lib/watchlist-sync");
const { AnimeView } = await import("@/views/anime");
const { useBpAnimeCwBase } = await import("@/views/big-picture/use-bp-anime-cw");
const { useBpLibraryFeed } = await import("@/views/big-picture/use-bp-library");
const { CalendarView } = await import("@/views/calendar");
const { DetailView } = await import("@/views/detail");
const { useMarkSeason } = await import("@/views/detail/series-episodes/use-mark-season");
const { Home } = await import("@/views/home");
const { HistoryTab } = await import("@/views/library/history-tab");
const { WatchlistTab } = await import("@/views/library/watchlist-tab");
const { useMobileCw } = await import("@/views/mobile/mobile-cw-row");
const { usePlayerWatched } = await import("@/views/player/hooks/use-player-watched");
const { Shows } = await import("@/views/shows");

const MIN = 60_000;
type Person = "anna" | "ben";
type Title = { id: string; name: string; type: "movie" | "series" };
type Item = {
  _id: string;
  type: string;
  name: string;
  isAnime?: boolean;
  _mtime: string;
  state: object;
};

const partsOf = (series: Title) =>
  Array.from({ length: 8 }, (_, i) => ({
    id: `${series.id}:1:${i + 1}`,
    season: 1,
    episode: i + 1,
    name: "A part",
    released: "2020-01-01T00:00:00.000Z",
  }));

let households = 0;

/**
 * Anna and Ben each have a Stremio account. Anna is in the middle of four titles, and Ben knows none
 * of them. She has `page` open. A `slow` account answers just as somebody else is chosen, and Ben's
 * does not answer at all when it is `away`; `alone`, he has none.
 */
async function household(
  t: TestContext,
  page: (film: Title, series: Title) => ReactNode,
  { slow = false, away = false, alone = false, choices = {} } = {},
) {
  households += 1;
  const film: Title = { id: `tt800000${households}`, type: "movie", name: "A film" };
  const series: Title = { id: `tt810000${households}`, type: "series", name: "A series" };
  const videos = partsOf(series);
  const watched = await encodeWatchedEpisodes(new Set(["1:3"]), videos);
  const hers: Item[] = [
    { ...film, _id: film.id },
    { ...series, _id: series.id },
    { _id: `tt820000${households}`, type: "series", name: "A known anime", isAnime: true },
    { _id: `kitsu:800000${households}`, type: "series", name: "An anime" },
  ].map((title) => {
    const state = { timeOffset: 24 * MIN, duration: 60 * MIN };
    const video_id = title._id.startsWith("kitsu") ? `${title._id}:5` : `${title._id}:1:5`;
    const _mtime = new Date().toISOString();
    if (title.type === "movie") return { ...title, _mtime, state };
    const seen = title.name === series.name ? { watched } : {};
    return { ...title, _mtime, state: { ...state, video_id, ...seen } };
  });
  const waiting: (() => void)[] = [];
  const written: string[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const address = String(input);
    if (address.includes("/discover/movie")) {
      const release_date = new Date().toISOString().slice(0, 10);
      return json({ results: [{ id: 1, title: film.name, release_date }], total_pages: 1 });
    }
    if (address.endsWith(`/meta/series/${series.id}.json`))
      return json({ meta: { ...series, videos } });
    const { authKey } = init?.body ? JSON.parse(String(init.body)) : { authKey: "" };
    if (away && authKey === "key-ben") return new Response("", { status: 503 });
    if (address.endsWith("/datastorePut")) written.push(authKey);
    const held = authKey === "key-anna" ? hers : [];
    if (address.endsWith("/datastoreMeta"))
      return json({ result: held.map((item) => [item._id, item._mtime]) });
    if (address.endsWith("/datastoreGet")) {
      const answer = JSON.stringify({ result: held });
      const text = () => new Promise((done) => waiting.push(() => done(answer)));
      return slow ? { ok: true, text } : json({ result: held });
    }
    return json({ result: [], metas: [] });
  }) as typeof fetch;

  let profiles!: ReturnType<typeof useProfiles>;
  function House() {
    profiles = useProfiles();
    return page(film, series);
  }
  const ids = { anna: `p-anna-${households}`, ben: `p-ben-${households}` };
  const view = await openHarbor(wholePage(<House />), () => {
    const person = { avatar: null, color: "#888888", createdAt: 1, kid: null, passwordHash: null };
    const family = (["anna", "ben"] as const).map((name) => ({
      ...person,
      id: ids[name],
      name,
      isPrimary: name === "anna",
      shareStremioWith: null,
    }));
    const settings = JSON.stringify({
      profilePromptInterval: "never",
      remoteControlEnabled: true,
      ...choices,
    });
    localStorage.setItem(
      "harbor.profiles.v1",
      JSON.stringify({ profiles: family, activeId: ids.anna }),
    );
    localStorage.setItem("harbor.settings", settings);
    localStorage.setItem("harbor.settings.shared", settings);
    for (const name of alone ? (["anna"] as const) : (["anna", "ben"] as const))
      localStorage.setItem(
        stremioSessionKey(ids[name]),
        JSON.stringify({ authKey: `key-${name}`, user: { _id: name, email: "" } }),
      );
  });
  t.after(view.unmount);
  await settle(600);
  return {
    opens: async (name: Person) => {
      await act(() => {
        void profiles.selectProfile(ids[name]);
        for (const answer of waiting.splice(0)) answer();
      });
      await settle(600);
    },
    /** Where the film starts for the one who is there, in minutes. */
    starts: () => readResumeMs(film.id) / MIN,
    /** What this PC has kept for the one who is there to go on with. */
    kept: () => listLocalCw().map((entry) => entry.name),
    /** Which of Anna's titles the page shows. */
    shown: () =>
      hers.map(({ name }) => name).filter((name) => document.body.textContent!.includes(name)),
    /** The accounts that were written into, one for each write since this was last asked. */
    written: () => written.splice(0),
    hers,
    series,
    ids,
  };
}

test("what Home has read in one account does not start a film for somebody else", async (t) => {
  const house = await household(t, () => <Home active />);
  assert.equal(house.starts(), 24);
  await house.opens("ben");
  assert.equal(house.starts(), 0);
  await house.opens("anna");
  assert.equal(house.starts(), 24);
});

test("nor does it when the answer comes just as somebody else is chosen", async (t) => {
  const house = await household(t, () => <Home active />, { slow: true });
  assert.equal(house.starts(), 0);
  await house.opens("ben");
  assert.equal(house.starts(), 0);
});

const names = (titles: { name: string }[]) => titles.map(({ name }) => <p key={name}>{name}</p>);
const marked = () => document.querySelector("p")!.textContent;
const TvAnime = () => names(useBpAnimeCwBase().raw);
const TvLibrary = () => names(useBpLibraryFeed("library").entries.map(({ meta }) => meta));
const Phone = () => names(useMobileCw());
const Shared = () => names(useContinueWatching());

for (const [where, page] of [
  ["the anime page", <AnimeView active />],
  ["the anime page of a TV", <TvAnime />],
] as const) {
  test(`${where} keeps what somebody watches in their account`, async (t) => {
    const house = await household(t, () => page);
    assert.deepEqual(house.kept(), ["An anime"]);
  });

  test(`${where} keeps nothing of it for the one who is chosen meanwhile`, async (t) => {
    const house = await household(t, () => page, { slow: true });
    await house.opens("ben");
    assert.deepEqual(house.kept(), []);
  });

  test(`${where} keeps its titles when the account does not answer any more`, async (t) => {
    const house = await household(t, () => page);
    await later(1);
    assert.deepEqual(house.shown(), ["A known anime", "An anime"]);
    globalThis.fetch = (async () => new Response("", { status: 503 })) as typeof fetch;
    await act(() => window.dispatchEvent(new Event("focus")));
    await settle(600);
    assert.deepEqual(house.shown(), ["A known anime", "An anime"]);
  });
}

const ALL = ["A film", "A series", "A known anime", "An anime"];
for (const [where, page, hers] of [
  ["Home", <Home active />, ALL],
  ["the page with shows", <Shows active />, ["A series"]],
  ["the anime page", <AnimeView active />, ["A known anime", "An anime"]],
  ["the anime page of a TV", <TvAnime />, ["A known anime", "An anime"]],
  ["My Library", <WatchlistTab mode="library" />, ALL],
  ["the history", <HistoryTab />, ALL.slice(1)],
  ["the library of a TV", <TvLibrary />, ALL],
  ["the phone", <Phone />, ALL.slice(0, 3)],
  ["what others may see", <Shared />, ALL.slice(0, 3)],
] as const)
  test(`${where} has nothing of somebody else, also when the own account does not answer`, async (t) => {
    const house = await household(t, () => page, { away: true });
    await later(1);
    assert.deepEqual(house.shown(), hers);
    await house.opens("ben");
    assert.deepEqual(house.shown(), []);
  });

test("a title that is taken off the list goes only from the list of who does it", async (t) => {
  const house = await household(t, () => <WatchlistTab mode="library" />);
  await later(1);
  const key = (person: string) => `harbor.watchlist.v1.${person}`;
  const people = [house.ids.anna, house.ids.ben];
  const saved = () => people.map((person) => JSON.parse(localStorage.getItem(key(person))!).length);
  for (const person of people)
    localStorage.setItem(key(person), JSON.stringify(house.hers.map(({ _id }) => _id)));
  const answer = globalThis.fetch;
  let taken!: () => void;
  globalThis.fetch = ((input: string, init?: RequestInit) =>
    String(input).endsWith("/datastorePut")
      ? new Promise((done) => (taken = () => done(answer(input, init))))
      : answer(input, init)) as typeof fetch;
  // The first click asks whether it is meant.
  for (const _click of [1, 2])
    await act(() => document.querySelector(".lucide-trash2")!.closest("button")!.click());
  await settle(600);
  await house.opens("ben");
  await act(() => taken());
  await settle(600);
  assert.deepEqual(saved(), [ALL.length - 1, ALL.length]);
});

test("My Library does not count what somebody else has", async (t) => {
  const house = await household(t, () => <WatchlistTab mode="library" />, { away: true });
  const counts = () => document.body.textContent!.includes(String(ALL.length));
  assert.ok(counts());
  await house.opens("ben");
  assert.ok(!counts());
});

test("the phone that steers Harbor gets nothing of somebody else", async (t) => {
  const house = await household(t, () => <RemoteHostMount />, { away: true });
  const sent = () => buildRemoteSnapshot().library!.history.map(({ name }) => name);
  assert.deepEqual(sent(), ALL);
  await house.opens("ben");
  assert.deepEqual(sent(), []);
});

test("what somebody has saved stays marked, and nothing that somebody else has", async (t) => {
  const house = await household(t, () => <WatchlistSync />, { away: true });
  const annas = house.hers.map(({ _id }) => _id);
  assert.deepEqual(watchlistAllIds(), annas);
  localStorage.setItem(`harbor.watchlist.aggregate.v1.${house.ids.ben}`, JSON.stringify(["tt5"]));
  await house.opens("ben");
  await act(() => refreshWatchlistAggregates("key-ben", false, false));
  assert.deepEqual(watchlistAllIds(), ["tt5"]);
  // Anna took something off her list just before she left.
  await act(() => refreshWatchlistAggregates("key-anna", false, false));
  assert.deepEqual(watchlistAllIds(), ["tt5"]);
  await house.opens("anna");
  assert.deepEqual(watchlistAllIds(), annas);
  // On her phone she takes another one off.
  house.hers.shift();
  await act(() => refreshWatchlistAggregates("key-anna", false, false));
  assert.deepEqual(watchlistAllIds(), annas.slice(1));
});

test("the calendar counts nothing as somebody's own that is in the account of somebody else", async (t) => {
  const choices = { calendarSource: "all", tmdbKey: "made-up" };
  const house = await household(t, () => <CalendarView active />, { away: true, choices });
  await later(1);
  const onlyOwn = async () => {
    const star = document.querySelector("button:not([aria-pressed]) > .lucide-star")!;
    await act(() => star.closest("button")!.click());
    return house.shown();
  };
  assert.deepEqual(await onlyOwn(), ["A film"]);
  await house.opens("ben");
  assert.deepEqual(await onlyOwn(), []);
});

const titlePage = (_film: Title, series: Title) => <DetailView meta={series} active />;
/** The fifth part has a button of its own, and "Play" names it when it goes on there. */
const fifths = () =>
  [...document.querySelectorAll("button")].filter((button) => /E5\b/.test(button.textContent!));

for (const [account, away] of [
  ["has never seen it", false],
  ["does not answer", true],
] as const)
  test(`a series does not go on where somebody else is, when the own account ${account}`, async (t) => {
    const house = await household(t, titlePage, { away });
    await later(1);
    assert.equal(fifths().length, 2);
    await house.opens("ben");
    assert.equal(fifths().length, 1);
  });

test("nor does it for two people with one Nuvio account", async (t) => {
  const series: Title = { id: "tt8400001", type: "series", name: "A series" };
  const { unmount } = await openWithNuvio(wholePage(titlePage(series, series)), () => {
    const family = nuvioFamily();
    family.stop(1, `${series.id}_s1e3`, 95, 2);
    family.stop(1, `${series.id}_s1e5`, 24, 1);
    const nuvio = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) =>
      String(input).endsWith(`/meta/series/${series.id}.json`)
        ? json({ meta: { ...series, videos: partsOf(series) } })
        : nuvio(input, init)) as typeof fetch;
    return family;
  });
  t.after(unmount);
  await settle(600);
  await later(1);
  const seen = () =>
    [...document.querySelectorAll("button:has(.lucide-check)")].filter((button) =>
      button.textContent!.includes("A part"),
    ).length;
  assert.deepEqual([fifths().length, seen()], [2, 1]);
  // It takes a while until the account answers.
  globalThis.fetch = (() => new Promise(() => {})) as typeof fetch;
  await act(() => void setActiveNuvioProfile(2, { unlocked: true }));
  await settle(600);
  assert.deepEqual([fifths().length, seen()], [1, 0]);
});

/** The button of a season, which has no list of its own on the page without TMDB. */
function Season({ series }: { series: Title }) {
  const enrichedEpisodes = partsOf(series).map(({ season, episode }) => ({
    seasonNumber: season,
    episodeNumber: episode,
    airDate: "2020-01-01",
  }));
  const mark = useMarkSeason({
    meta: series,
    imdbId: series.id,
    active: 1,
    enrichedEpisodes: enrichedEpisodes as never,
    simklConnected: false,
  });
  return <button onClick={() => mark(true)}>The whole season</button>;
}

test("the page of a series writes only what is marked, and into the account of who marks it", async (t) => {
  const page = (film: Title, series: Title) => (
    <>
      {titlePage(film, series)}
      <Season series={series} />
    </>
  );
  const house = await household(t, page);
  const marks = async () => {
    await click("The whole season");
    await settle(600);
    return house.written();
  };
  await later(1);
  assert.deepEqual(house.written(), []);
  // Anna has watched on elsewhere.
  await act(() => applyRemoteWatched(house.series.id, [{ season: 1, episode: 4 }], []));
  await settle(600);
  assert.deepEqual(house.written(), []);
  assert.deepEqual(await marks(), ["key-anna"]);
  // Something about the people here changes, such as a name.
  await act(() => window.dispatchEvent(new CustomEvent("harbor:profiles-updated")));
  await settle(600);
  assert.deepEqual(house.written(), []);
  await house.opens("ben");
  await house.opens("anna");
  await house.opens("ben");
  assert.deepEqual(house.written(), []);
  assert.deepEqual(await marks(), ["key-ben"]);
});

/** Which parts of a series the player marks as seen. */
function Player({ meta }: { meta: Title }) {
  const { authKey } = useAuth();
  const { watchedFor } = usePlayerWatched({ meta, authKey, imdbId: null, enabled: true });
  return (
    <p>
      {[1, 2, 3, 4].filter((episode) => watchedFor({ season: 1, episode, name: "" })).join(", ")}
    </p>
  );
}

test("the player marks nothing as seen that somebody else has seen", async (t) => {
  const house = await household(t, (_film, series) => <Player meta={series} />, { away: true });
  assert.equal(marked(), "3");
  await house.opens("ben");
  assert.equal(marked(), "");
});

test("nor does it when a Nuvio account does not answer for the one who is chosen", async (t) => {
  const series: Title = { id: "tt8300001", type: "series", name: "A series" };
  const { unmount } = await openWithNuvio(wholePage(<Player meta={series} />), () => {
    const family = nuvioFamily();
    family.stop(1, `${series.id}_s1e3`, 95, 1);
    return family;
  });
  t.after(unmount);
  await act(() => void pullWatchProgressFromNuvio());
  await settle(600);
  assert.equal(marked(), "3");
  globalThis.fetch = (async () => new Response("", { status: 503 })) as typeof fetch;
  await act(() => void setActiveNuvioProfile(2, { unlocked: true }));
  await settle(600);
  assert.equal(marked(), "");
});

test("the history waits for no answer when the one who is chosen has no account", async (t) => {
  const house = await household(t, () => <HistoryTab />, { slow: true, alone: true });
  const [accessToken, createdAt] = ["made-up", Math.floor(Date.now() / 1000)];
  const session = { accessToken, refreshToken: accessToken, createdAt, expiresIn: 90 * 24 * 3600 };
  await act(() => trakt.setSession({ ...session, username: null }));
  t.after(() => act(() => trakt.setSession(null)));
  await settle(600);
  const waits = () => document.querySelector(".animate-spin") !== null;
  assert.ok(waits());
  await house.opens("ben");
  assert.ok(!waits());
});
