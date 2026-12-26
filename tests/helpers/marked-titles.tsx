import type { TestContext } from "node:test";
import { deflateSync, inflateSync } from "node:zlib";
import { useEffect } from "react";
import "../_indexeddb-stub.ts";
import { down, json } from "./flaky-service.ts";
import { openHarbor } from "./harbor-page.tsx";
import { act } from "./picker-dom.tsx";
import { wholePage } from "./whole-page.tsx";
import { later, settle } from "./window-keys.tsx";

const { useAuth } = await import("@/lib/auth");
const { meta: askCinemeta } = await import("@/lib/cinemeta");
const { isManuallyWatched, setManualWatched } = await import("@/lib/manual-watched");
const { markMetaWatched, markMovieWatched, unmarkMovieWatched } =
  await import("@/lib/mark-watched");
const { setContextWatched } = await import("@/lib/media-context-actions");
const { isMovieWatchedLocal, setMovieWatchedLocal } = await import("@/lib/movie-watched");
const { useProfiles } = await import("@/lib/profiles");
const { libraryGetOneStrict } = await import("@/lib/stremio");
const { saveStremioBookmark } = await import("@/lib/stremio-bookmark");
const { syncSeriesWatchedToStremio } = await import("@/lib/stremio-episode-watched");
const { startMarksRetry } = await import("@/lib/stremio-marks-retry");
const { stremioSessionKey } = await import("@/lib/stremio-session");
const { decodeWatchedEpisodes, encodeWatchedEpisodes } = await import("@/lib/stremio-watched");
const { reconcileRemoteWatched } = await import("@/lib/stremio-watched-pull");
const { cloudLibraryPut, flushWriteQueue } = await import("@/lib/stremio-write-queue");
const { clearStremioTitleHistory } = await import("@/lib/stremio-history");
const { captureMembershipProfile } = await import("@/lib/membership-operations");
const { setSession } = await import("@/lib/trakt/session");
const { useAnimeWatchedRouting } =
  await import("@/views/detail/anime-episodes/use-anime-watched-routing");
const { useMarkSeason } = await import("@/views/detail/series-episodes/use-mark-season");

type Person = "anna" | "ben";
type Item = {
  _id: string;
  _mtime: string;
  state: {
    watched?: string | null;
    flaggedWatched?: number;
    timesWatched?: number;
    timeOffset?: number;
    lastWatched?: string;
    video_id?: string;
    season?: number;
    episode?: number;
  };
};
export const ALL = ["1:1", "1:2", "1:3", "1:4"];
/** An add-on that has titles, for people who do not want Cinemeta. */
const TITLES = {
  transportUrl: "https://titles.example/manifest.json",
  manifest: {
    id: "titles",
    name: "Titles",
    version: "1.0.0",
    resources: ["meta"],
    types: ["series"],
    idPrefixes: ["tt"],
    catalogs: [],
  },
};

/** What does not answer. */
export const nothing = () => false;
export const everything = () => true;
export const stremio = (address: string) => address.includes("/datastore");
/** Long enough for a service that is asked again after a minute. */
export const SOON = 130;

let homes = 0;

/**
 * Anna and Ben each have a Stremio account, and there are a film and a series to mark.
 * Harbor has the list of episodes already, unless it is `unknown`. The page can have a `list` too:
 * by the numbers that Stremio counts with, or by those of another service, which lacks one.
 * Harbor can have the film `byTmdb`: then only Stremio calls it by its IMDb id.
 */
export async function home(
  t: TestContext,
  {
    unknown = false,
    byAddons = false,
    byTmdb = false,
    country = "",
    list = "" as "" | "its own" | "another",
    onTrakt = false,
  } = {},
) {
  homes += 1;
  const imdb = `tt960000${homes}`;
  const film = { id: byTmdb ? `tmdb:movie:96${homes}` : imdb, type: "movie", name: "A film" };
  const series = { id: `tt970000${homes}`, type: "series", name: "A series" };
  const videos = [1, 2, 3, 4].map((episode) => ({
    id: `${series.id}:1:${episode}`,
    name: `Part ${episode}`,
    season: 1,
    episode,
    released: "2020-01-01T00:00:00.000Z",
  }));
  const others = videos.slice(1).map((video) => ({ ...video, id: `tmdb:${video.id}` }));
  const accounts = new Map<string, Map<string, Item>>();
  const library = (authKey: string) => {
    if (!accounts.has(authKey)) accounts.set(authKey, new Map());
    return accounts.get(authKey)!;
  };
  const services = {
    silent: nothing as (address: string) => boolean,
    /** What takes its time. */
    slow: nothing as (address: string) => boolean,
    /** What is done at once, but takes its time to say so. */
    late: nothing as (address: string) => boolean,
    /** What is never answered. */
    never: nothing as (address: string) => boolean,
    /** true: Stremio does what it is told, but nobody hears that. */
    answersGetLost: false,
    writes: 0,
    /** Every question so far. */
    asked: 0,
    episodes: videos,
  };
  const waiting: (() => void)[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const address = String(input);
    services.asked += 1;
    if (services.silent === everything) throw new TypeError("Failed to fetch");
    if (services.silent(address)) return down();
    const takesItsTime = () => new Promise<void>((answer) => waiting.push(answer));
    if (services.slow(address)) await takesItsTime();
    if (services.never(address))
      await new Promise((_, giveUp) => init?.signal?.addEventListener("abort", giveUp));
    if (address.includes(`/meta/series/${series.id}.json`))
      return json({
        meta: { ...series, videos: services.episodes, country, genres: country && ["Animation"] },
      });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (address.endsWith("/addonCollectionGet")) return json({ result: { addons: [TITLES] } });
    if (address.endsWith("/login")) {
      const _id = body.email.split("@")[0];
      return json({ result: { authKey: `key-${_id}`, user: { _id, email: body.email } } });
    }
    if (!address.includes("/datastore")) return json({ result: [], metas: [] });
    if (address.endsWith("/datastorePut")) {
      services.writes += 1;
      for (const item of body.changes) library(body.authKey).set(item._id, structuredClone(item));
      if (services.late(address)) await takesItsTime();
      if (services.answersGetLost) throw new TypeError("Failed to fetch");
      return json({ result: { success: true } });
    }
    const held = [...library(body.authKey).values()];
    return json({ result: held.filter(({ _id }) => body.ids?.includes(_id)) });
  }) as typeof fetch;

  let now!: { auth: ReturnType<typeof useAuth>; profiles: ReturnType<typeof useProfiles> };
  let markSeason!: (watched: boolean) => void;
  let markAnimeSeason!: (watched: boolean) => void;
  function House() {
    now = { auth: useAuth(), profiles: useProfiles() };
    markSeason = useMarkSeason({
      meta: { ...series, videos: list && (list === "another" ? others : videos) } as never,
      imdbId: series.id,
      active: 1,
      enrichedEpisodes: videos.map(({ released, ...episode }) => ({
        ...episode,
        airDate: released,
        seasonNumber: 1,
        episodeNumber: episode.episode,
      })) as never,
      simklConnected: false,
    });
    const { markMany } = useAnimeWatchedRouting(series as never, [], undefined, series.id);
    const rows = videos.map(({ id, episode, released }) => ({
      id,
      number: episode,
      imdbSeason: 1,
      imdbEpisode: episode,
      airdate: released,
    }));
    markAnimeSeason = (watched) => markMany(rows as never, watched);
    useEffect(startMarksRetry, []);
    useEffect(() => {
      if (!unknown) void askCinemeta("series", series.id);
    }, []);
    return null;
  }
  const ids = { anna: `p-anna-${homes}`, ben: `p-ben-${homes}` };
  const view = await openHarbor(wholePage(<House />), () => {
    const person = { avatar: null, color: "#888888", createdAt: 1, kid: null, passwordHash: null };
    const profiles = (["anna", "ben"] as const).map((name) => ({
      ...person,
      id: ids[name],
      name,
      isPrimary: name === "anna",
      shareStremioWith: null,
    }));
    const settings = JSON.stringify({ profilePromptInterval: "never" });
    localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: ids.anna }));
    localStorage.setItem("harbor.settings", settings);
    localStorage.setItem("harbor.settings.shared", settings);
    for (const name of ["anna", "ben"] as const)
      localStorage.setItem(
        stremioSessionKey(ids[name]),
        JSON.stringify({ authKey: `key-${name}`, user: { _id: name, email: "" } }),
      );
  });
  t.after(view.unmount);
  if (onTrakt) {
    const createdAt = Math.floor(Date.now() / 1000);
    const session = { accessToken: "made up", refreshToken: "made up", createdAt };
    setSession({ ...session, expiresIn: 90 * 24 * 3600, username: "anna" });
    t.after(() => setSession(null));
  }
  // The page writes its own settings there while it opens.
  if (byAddons) localStorage.setItem("harbor.settings", '{"addonOnlyMetadata":true}');

  /** Packing the marks takes real turns. */
  const goesOn = async () => {
    for (let turn = 0; turn < 8; turn += 1) await settle();
  };
  return {
    services,
    /** The list of episodes by which another service counts. */
    others,
    /** What was asked while something took its time is answered now. */
    answers: async () => {
      services.slow = services.late = nothing;
      for (const answer of waiting.splice(0)) answer();
      await goesOn();
    },
    isBackOnline: async () => {
      await act(() => void window.dispatchEvent(new Event("online")));
      await goesOn();
    },
    restarts: async () => {
      await view.restart();
      await goesOn();
    },
    opens: async (name: Person) => {
      await act(() => void now.profiles.selectProfile(ids[name]));
      await settle();
    },
    signsIn: async (name: string) => {
      await act(() => now.auth.signIn(`${name}@home.example`, "made up"));
      await settle();
    },
    signsOut: async () => {
      await act(() => void now.auth.signOut());
      await settle();
    },
    /** Whether Stremio or Nuvio keeps what is watched from now on. */
    chooses: async (provider: "stremio" | "nuvio") => {
      await act(() => {
        localStorage.setItem("harbor.account-provider", provider);
        const detail = { provider };
        window.dispatchEvent(new CustomEvent("harbor:account-provider-changed", { detail }));
      });
      await goesOn();
    },
    marksSeason: async (watched: boolean) => {
      await act(() => markSeason(watched));
      await goesOn();
    },
    /** The same on the page of an anime, which has a list of its own. */
    marksAnimeSeason: async (watched: boolean) => {
      await act(() => markAnimeSeason(watched));
      await goesOn();
    },
    marksFilm: async (watched: boolean, id = film.id) => {
      const title = { ...film, id } as never;
      await act(() => void (watched ? markMovieWatched : unmarkMovieWatched)(title, imdb));
      await goesOn();
    },
    /** The film as a page has it that knows only its IMDb id. */
    imdb,
    /** Marks the whole series in a row that has it from TMDB. */
    marksSeriesInARow: async () => {
      const title = { ...series, id: `tmdb:tv:${homes}` } as never;
      await act(() => void markMetaWatched(title, series.id));
      await goesOn();
    },
    /** Ticks an episode in its menu, or the film. */
    ticks: async (episode: number | null, watched = true) => {
      const imdbId = episode ? series.id : imdb;
      const chosen = { imdbId, ...(episode && { episode: { season: 1, episode } }) };
      const title = (episode ? series : film) as never;
      await act(() => void setContextWatched(title, watched, chosen));
      await goesOn();
    },
    /** Watches an episode to its end. */
    finishes: async (episode: number) => {
      await act(() => {
        setManualWatched(series.id, 1, episode, true);
        return syncSeriesWatchedToStremio(series as never, series.id);
      });
      await goesOn();
    },
    /** The same in the player, which saves its place before. */
    watches: async (episode: number) => {
      const held = (await libraryGetOneStrict("key-anna", series.id))!;
      const video_id = `${series.id}:1:${episode}`;
      const state = { ...held.state, video_id, timeOffset: 600_000 };
      const item = { ...held, _mtime: new Date().toISOString(), state };
      await act(() => cloudLibraryPut("key-anna", item as never));
      await later(1_200, 5);
      await act(() => {
        setManualWatched(series.id, 1, episode, true);
        return syncSeriesWatchedToStremio(series as never, series.id);
      });
      await goesOn();
    },
    /** A page asks the account for the series. */
    looksUp: () => act(() => libraryGetOneStrict("key-anna", series.id)),
    /** Marks a series of which nobody knows the episodes. */
    marksUnknown: async (id: string) => {
      const title = { id, type: "series", name: id };
      await act(() => syncSeriesWatchedToStremio(title as never, id));
      await settle();
    },
    /** What the player does when the film goes on after the first minute. */
    beginsFilmAgain: async () => {
      const held = library("key-anna").get(imdb);
      const state = { flaggedWatched: 0, timesWatched: 0, ...held?.state, timeOffset: 600_000 };
      const _mtime = new Date().toISOString();
      const item = { ...film, _id: imdb, _mtime, state: { ...state, flaggedWatched: 0 } };
      await act(() => {
        setMovieWatchedLocal(film.id, false);
        return cloudLibraryPut("key-anna", item as never);
      });
    },
    /** The same with the series, of which the player knows the ticks from before. */
    beginsSeriesAgain: async () => {
      const held = library("key-anna").get(series.id)!;
      const state = { ...held.state, video_id: `${series.id}:1:1`, timeOffset: 600_000 };
      const item = { ...held, _mtime: new Date().toISOString(), state };
      await act(() => void cloudLibraryPut("key-anna", item as never));
      await goesOn();
    },
    clearsFilm: () => {
      const profile = captureMembershipProfile()!;
      return act(() => clearStremioTitleHistory({ id: imdb, authKey: "key-anna", profile }));
    },
    /** What the app does every minute, whoever is there. */
    sendsPlaces: () => act(flushWriteQueue),
    /** Anna puts both on the list of what she wants to see. */
    saves: async () => {
      await act(() => saveStremioBookmark("key-anna", series.id, series));
      await act(() => saveStremioBookmark("key-anna", imdb, film));
    },
    /** What the account holds of the series cannot be read any more. */
    spoils: (name: Person) =>
      library(`key-${name}`).set(series.id, {
        ...series,
        _id: series.id,
        _mtime: "2020-01-01T00:00:00.000Z",
        state: { watched: "broken" },
      }),
    /** On a phone somebody has watched on: that is all the account knows. */
    onAPhone: async (name: Person, ...ticked: string[]) => {
      const ticks = await encodeWatchedEpisodes(new Set(ticked), videos as never);
      const [, upTo, bits] = /^(.*:)(.*)$/.exec(ticks!)!;
      // Its app packs them in another way than Harbor.
      const packed = deflateSync(inflateSync(Buffer.from(bits, "base64")), { level: 0 });
      const watched = upTo + packed.toString("base64");
      const _mtime = new Date(Date.now() + 1_000).toISOString();
      const state = { watched, lastWatched: _mtime };
      library(`key-${name}`).set(series.id, { ...series, _id: series.id, _mtime, state });
    },
    /** There somebody has begun the series again. The ticks of the first time are still there. */
    playsOnAPhone: (name: Person, episode: number) => {
      const held = library(`key-${name}`).get(series.id)!;
      const _mtime = new Date(Date.now() + 1_000).toISOString();
      const state = { ...held.state, video_id: `${series.id}:1:${episode}`, timeOffset: 1_000 };
      library(`key-${name}`).set(series.id, { ...held, _mtime, state });
    },
    /** Where the phone says that it is in the series. */
    standsOnAPhone: (name: Person, place: Partial<Item["state"]>) => {
      const held = library(`key-${name}`).get(series.id)!;
      library(`key-${name}`).set(series.id, { ...held, state: { ...held.state, ...place } });
    },
    filmOnAPhone: (name: Person, state: Item["state"]) => {
      const _mtime = new Date(Date.now() + 1_000).toISOString();
      library(`key-${name}`).set(imdb, { ...film, _id: imdb, _mtime, state });
    },
    /** Home takes over what the account of the one who is there has. */
    arrives: async () => {
      reconcileRemoteWatched([...library(now.auth.authKey!).values()] as never);
      await goesOn();
    },
    /** What is marked here for the one who is there: the episodes, and the film. */
    here: () => [
      ALL.filter((_, i) => isManuallyWatched(series.id, 1, i + 1)),
      isMovieWatchedLocal(film.id),
    ],
    /** The same in an account. */
    inAccount: async (name: string) => {
      const held = library(`key-${name}`);
      const ticked = await decodeWatchedEpisodes(
        held.get(series.id)?.state.watched,
        videos as never,
      );
      return [[...ticked].sort(), !!held.get(imdb)?.state.flaggedWatched];
    },
    filmOf: (name: Person) => library(`key-${name}`).get(imdb)!.state,
    /** When both were watched last, for the account. */
    watchedAt: (name: Person) =>
      [series.id, imdb].map((id) =>
        Date.parse(library(`key-${name}`).get(id)?.state.lastWatched ?? ""),
      ),
  };
}
