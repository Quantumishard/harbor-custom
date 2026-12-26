import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import "./_localstorage-stub.ts";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";

const API_BASE = "https://example.org";
const showUrl = `${API_BASE}/themes/api/title/series/tt11280740`;

function harness() {
  let now = 1_800_000_000_000;
  let seq = 0;
  const timers = new Map();
  const sent = [];
  const exports = {};
  const source = readFileSync(new URL("../src/lib/discord/presence.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  // The card text lives in its own module; it imports types only, so it runs on its own.
  const phrasesSource = readFileSync(
    new URL("../src/lib/discord/phrases.ts", import.meta.url),
    "utf8",
  );
  const { outputText: phrasesText } = ts.transpileModule(phrasesSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const phrases = {};
  runInNewContext(phrasesText, {
    exports: phrases,
    require(name) {
      throw Error(name);
    },
  });
  const plainModule = (file) => {
    const source = readFileSync(new URL(`../src/lib/discord/${file}`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    });
    const mod = {};
    runInNewContext(outputText, {
      exports: mod,
      require(name) {
        throw Error(name);
      },
    });
    return mod;
  };
  // The mute list and the square poster are plain modules too, so the card can be
  // loaded without the app.
  const titleProfiles = plainModule("title-profiles.ts");
  const squarePoster = plainModule("square-poster.ts");
  class MockDate extends Date {
    static now() {
      return now;
    }
  }
  runInNewContext(outputText, {
    exports,
    Date: MockDate,
    Intl,
    window: {
      __TAURI_INTERNALS__: {},
      setTimeout(fn, ms) {
        timers.set(++seq, { fn, due: now + ms });
        return seq;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
    require(name) {
      if (name === "@tauri-apps/api/core")
        return { invoke: (cmd, args) => sent.push({ cmd, args }) };
      if (name === "@/lib/config/endpoints") return { HARBOR_API_BASE: API_BASE };
      if (name === "@/lib/manga/title") return { stripColorTag: (x) => x };
      if (name === "./manga-cover")
        return { mangaDiscordCover: (x) => x, onMangaCoverResolved() {} };
      if (name === "./phrases") return phrases;
      if (name === "./title-profiles") return titleProfiles;
      if (name === "./square-poster") return squarePoster;
      throw Error(name);
    },
  });
  async function advance(ms = 800) {
    const end = now + ms;
    while (true) {
      const next = [...timers].sort((a, b) => a[1].due - b[1].due)[0];
      if (!next || next[1].due > end) break;
      now = next[1].due;
      timers.delete(next[0]);
      next[1].fn();
    }
    now = end;
    await new Promise((resolve) => setImmediate(resolve));
  }
  const config = {
    enabled: true,
    hideTitle: false,
    showWhenPaused: true,
    showWhenBrowsing: true,
    showPoster: true,
    showTimestamp: true,
    showPartyJoin: true,
    showMusic: true,
    hideMusicWhenPaused: true,
    showWebsiteButton: true,
    linkSite: "imdb",
    showTitleLink: true,
    showEpisodeLink: true,
    showDescription: false,
    language: "en",
    profiles: [],
    useProfiles: false,
    squarePosters: false,
    showWishlist: false,
  };
  const song = {
    title: "Blinding Lights",
    artist: "The Weeknd",
    paused: false,
    positionSec: 16,
    durationSec: 200,
    artwork: "https://example.org/album.png",
  };
  const manga = {
    mangaId: "berserk",
    title: "Berserk",
    chapter: "42",
    chapterLabel: "Chapter 42",
    page: 12,
    totalPages: 24,
    cover: "https://example.org/manga.png",
  };
  return {
    api: exports,
    phrases,
    titleProfiles,
    config,
    song,
    manga,
    advance,
    now: () => now / 1000,
    last: () => sent.filter((x) => x.cmd === "discord_set_presence").at(-1)?.args.p,
    lastCommand: () => sent.at(-1)?.cmd,
    sentCount: () => sent.length,
  };
}

test("Harbor links accept only an IMDb title and an optional series episode pair", () => {
  const { harborTitleUrl } = harness().api;
  assert.equal(harborTitleUrl("tt11280740", "series"), showUrl);
  assert.equal(harborTitleUrl("tt11280740", "series", 0, 9999), `${showUrl}/0/9999`);
  for (const id of ["tt1234567", "tt1234567890"]) {
    assert.equal(harborTitleUrl(id, "movie"), `${API_BASE}/themes/api/title/movie/${id}`);
  }
  for (const id of [undefined, "kitsu:123", "tt123456", "tt12345678901", "tt1234567/1/2"]) {
    assert.equal(harborTitleUrl(id, "series"), undefined);
  }
  assert.equal(harborTitleUrl("tt11280740", "anime"), undefined);
  assert.equal(harborTitleUrl("tt11280740", "movie", 2, 3), undefined);
  for (const invalid of [undefined, -1, 10000, 1.5, NaN, "3"]) {
    assert.equal(harborTitleUrl("tt11280740", "series", invalid, 3), undefined);
    assert.equal(harborTitleUrl("tt11280740", "series", 2, invalid), undefined);
  }
});

test("new cards default to Harbor and saved global and per-title sites survive loading", () => {
  const { titleProfiles } = harness();
  assert.equal(titleProfiles.PROFILE_DEFAULTS.linkSite, "harbor");
  assert.equal(parseStoredSettings(null).settings.discordLinkSite, "harbor");
  for (const linkSite of [undefined, "unknown", "harbor", "imdb", "simkl", "tmdb"]) {
    const expected = !linkSite || linkSite === "unknown" ? "harbor" : linkSite;
    const raw = JSON.stringify({
      discordLinkSite: linkSite,
      discordTitleProfiles: [{ id: "tt11280740", linkSite }],
    });
    const { settings } = parseStoredSettings(raw);
    assert.equal(settings.discordLinkSite, expected);
    assert.equal(settings.discordTitleProfiles[0].linkSite, expected);
  }
});

test("Harbor separates title and episode links and retains IMDb scores and dates", async () => {
  const h = harness();
  const config = { ...h.config, linkSite: "harbor" };
  h.api.configureDiscord(config);
  h.api.setPlaybackPresence({
    title: "Severance",
    metaId: "tt11280740",
    metaType: "series",
    year: 2022,
    season: 2,
    episode: 3,
    rating: 8.5,
    siteInfo: { imdb: { rating: 8.5, date: "2025-01-31" }, tmdb: { rating: 7, year: 2024 } },
    imdbUrl: "https://www.imdb.com/title/tt11280740/",
    paused: false,
  });
  await h.advance();
  const card = h.last();
  assert.equal(card.buttons[0].url, showUrl);
  assert.equal(card.buttons[1].url, "https://harborcommunity.site");
  assert.equal(card.largeUrl, showUrl);
  assert.equal(card.smallUrl, `${showUrl}/2/3`);
  assert.match(card.details, /8\.5/);
  assert.equal(card.state, "2022");
  assert.equal(card.smallText, "⭐ 8.5 · Jan 31, 2025");
  for (const { code } of LANGUAGES) {
    h.api.configureDiscord({ ...config, language: code, showWebsiteButton: false });
    await h.advance();
    const text = h.phrases.rpcText(code);
    const [title, episode] = h.last().buttons;
    assert.equal(title.label, h.phrases.fill(text.viewOn, { site: "Harbor" }));
    assert.equal(episode.label, h.phrases.fill(text.viewEpisodeOn, { site: "Harbor" }));
    assert.equal(episode.url, card.smallUrl);
  }
});

test("a title opened by another catalogue's id links by its IMDb id, an anime without its episode", async () => {
  const h = harness();
  h.api.configureDiscord({ ...h.config, linkSite: "harbor" });
  const play = {
    title: "Severance",
    metaType: "series",
    season: 2,
    episode: 3,
    imdbUrl: "https://www.imdb.com/title/tt11280740/",
    paused: false,
  };
  h.api.setPlaybackPresence({ ...play, metaId: "tmdb:tv:95396" });
  await h.advance();
  assert.equal(h.last().buttons[0].url, showUrl);
  assert.equal(h.last().smallUrl, `${showUrl}/2/3`);
  h.api.setPlaybackPresence({ ...play, metaId: "kitsu:1:3" });
  await h.advance();
  assert.equal(h.last().buttons[0].url, showUrl);
  assert.ok(!JSON.stringify(h.last()).includes(`${showUrl}/`));
});

test("Harbor links respect the card's privacy and link switches", async () => {
  const h = harness();
  const config = { ...h.config, linkSite: "harbor" };
  const show = { metaId: "tt11280740", metaType: "series", name: "Severance" };
  h.api.configureDiscord(config);
  h.api.setBrowsePresence(show);
  await h.advance();
  assert.equal(h.last().buttons[0].url, showUrl);
  assert.equal(h.last().largeUrl, showUrl);
  const noTitleLink = () => assert.ok(!JSON.stringify(h.last()).includes("/themes/api/title/"));
  h.api.configureDiscord({ ...config, showTitleLink: false });
  await h.advance();
  noTitleLink();
  h.api.setPlaybackPresence({ ...show, title: show.name, season: 2, episode: 3 });
  await h.advance();
  assert.equal(h.last().largeUrl, undefined);
  assert.equal(h.last().buttons[0].url, `${showUrl}/2/3`);
  h.api.configureDiscord({ ...config, showEpisodeLink: false });
  await h.advance();
  assert.equal(h.last().smallUrl, undefined);
  assert.equal(h.last().largeUrl, showUrl);
  h.api.configureDiscord({ ...config, hideTitle: true });
  await h.advance();
  noTitleLink();
  const useProfile = (overrides) => {
    const profiles = h.titleProfiles.sanitizeTitleProfiles([
      { id: show.metaId, linkSite: "harbor", ...overrides },
    ]);
    h.api.configureDiscord({ ...h.config, useProfiles: true, profiles });
  };
  useProfile({ showLinks: false });
  await h.advance();
  noTitleLink();
  useProfile({ showName: false });
  await h.advance();
  noTitleLink();
  useProfile({ hidden: true });
  await h.advance();
  assert.equal(h.lastCommand(), "discord_clear");
  useProfile({});
  await h.advance();
  assert.equal(h.last().largeUrl, showUrl);
  h.api.setPrivateReaderPresence(true);
  await h.advance();
  assert.equal(h.lastCommand(), "discord_clear");
});

test("a non-IMDb title falls back to the available site and its label", async () => {
  const h = harness();
  h.api.configureDiscord({ ...h.config, linkSite: "harbor" });
  const tmdbUrl = "https://www.themoviedb.org/tv/30983";
  h.api.setBrowsePresence({ metaId: "kitsu:1", metaType: "series", tmdbUrl });
  await h.advance();
  assert.equal(h.last().largeUrl, tmdbUrl);
  assert.equal(h.last().buttons[0].url, tmdbUrl);
  const label = h.phrases.fill(h.phrases.rpcText("en").viewOn, { site: "TMDB" });
  assert.equal(h.last().buttons[0].label, label);
});

test("page and chapter changes preserve music timestamps, even after 60 seconds", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setReadingPresence(h.manga);
  h.api.setMusicPresence(h.song);
  await h.advance();
  const { startTs, endTs } = h.last();
  assert.equal(h.last().name, undefined);
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.equal(h.last().state, undefined);
  assert.equal(h.last().largeText, "Chapter 42 \u00b7 Page 12/24");
  await h.advance(60000);
  h.api.setReadingPresence({ ...h.manga, page: 13 });
  await h.advance();
  assert.equal(h.last().largeText, "Chapter 42 \u00b7 Page 13/24");
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.equal(h.last().startTs, startTs);
  assert.equal(h.last().endTs, endTs);
  h.api.setReadingPresence({ ...h.manga, chapterLabel: "Chapter 43", page: 1 });
  await h.advance();
  assert.equal(h.last().startTs, startTs);
  h.api.setReadingPresence(null);
  await h.advance();
  assert.equal(h.last().details, "Blinding Lights");
  assert.equal(h.last().startTs, startTs);
});

test("paused music disappears after grace period; resume restores actual progress", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setReadingPresence(h.manga);
  h.api.setMusicPresence(h.song);
  await h.advance();
  h.api.setMusicPresence({ ...h.song, paused: true, positionSec: 40 });
  await h.advance();
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.equal(h.last().largeText, "Chapter 42 \u00b7 Page 12/24");
  assert.equal(h.last().startTs, undefined);
  h.api.setReadingPresence({ ...h.manga, page: 14 });
  await h.advance();
  await h.advance(2200);
  assert.equal(h.last().details, "Berserk");
  h.api.setMusicPresence({ ...h.song, positionSec: 40 });
  await h.advance();
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.ok(Math.abs(h.now() - h.last().startTs - 40) < 2);
  h.api.setMusicPresence({ ...h.song, positionSec: 95 });
  await h.advance();
  assert.ok(Math.abs(h.now() - h.last().startTs - 95) < 2);
});

test("hide paused off retains combined presence without running timestamps", async () => {
  const h = harness();
  h.api.configureDiscord({ ...h.config, hideMusicWhenPaused: false });
  h.api.setReadingPresence(h.manga);
  h.api.setMusicPresence({ ...h.song, paused: true });
  await h.advance(10000);
  h.api.setReadingPresence({ ...h.manga, page: 15 });
  await h.advance();
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.equal(h.last().largeText, "Chapter 42 \u00b7 Page 15/24");
  assert.equal(h.last().startTs, undefined);
  assert.equal(h.last().endTs, undefined);
  h.api.configureDiscord({ ...h.config, hideMusicWhenPaused: false, showWhenPaused: false });
  await h.advance();
  assert.equal(h.last().details, "Berserk");
});

test("the big cover names the show and year and the small badge names episode score and full air date", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setPlaybackPresence({
    title: "How I Met Your Mother",
    year: 2005,
    season: 1,
    episode: 5,
    episodeTitle: "Okay Awesome",
    paused: false,
    positionSec: 0,
    durationSec: 1200,
  });
  await h.advance();
  assert.equal(h.last().largeText, "How I Met Your Mother (2005)");
  assert.equal(h.last().smallText, "Season 1, Episode 5");

  h.api.setPlaybackPresence({
    title: "How I Met Your Mother",
    year: 2005,
    season: 1,
    episode: 5,
    episodeTitle: "Okay Awesome",
    siteInfo: {
      imdb: { rating: 8.6, year: 2005, date: "2005-10-10" },
      tmdb: { rating: 8.2, year: 2005, date: "2005-10-10" },
      simkl: { rating: 8.9, year: 2005, date: "2005-10-10" },
    },
    paused: false,
    positionSec: 0,
    durationSec: 1200,
  });
  await h.advance();
  assert.equal(h.last().smallText, "\u2b50 8.6 \u00b7 Oct 10, 2005");
  h.api.configureDiscord({ ...h.config, linkSite: "tmdb" });
  await h.advance();
  assert.equal(h.last().smallText, "\u2b50 8.2 \u00b7 Oct 10, 2005");
  h.api.configureDiscord({ ...h.config, linkSite: "simkl" });
  await h.advance();
  assert.equal(h.last().smallText, "\u2b50 8.9 \u00b7 Oct 10, 2005");
});

test("a title profile can hide the card or change its parts", async () => {
  const h = harness();
  const playback = {
    title: "How I Met Your Mother",
    metaId: "tt0460649",
    year: 2005,
    posterUrl: "https://example.org/poster.png",
    paused: false,
    positionSec: 0,
    durationSec: 1200,
  };
  const profile = {
    id: "tt0460649",
    name: "How I Met Your Mother",
    hidden: true,
    showPoster: true,
    showName: true,
    showDescription: false,
    showLinks: true,
    showTimestamp: true,
  };
  h.api.configureDiscord({ ...h.config, useProfiles: true, profiles: [profile] });
  h.api.setPlaybackPresence(playback);
  h.api.setBrowsePresence({ details: "Browsing home" });
  await h.advance();
  assert.equal(h.lastCommand(), "discord_clear");
  h.api.configureDiscord({
    ...h.config,
    useProfiles: true,
    profiles: [{ ...profile, hidden: false, showPoster: false }],
  });
  await h.advance();
  assert.equal(h.last().posterUrl, undefined);
  assert.equal(h.last().details, "How I Met Your Mother");
  h.api.configureDiscord({
    ...h.config,
    useProfiles: true,
    profiles: [{ ...profile, hidden: false, showName: false }],
  });
  await h.advance();
  assert.equal(h.last().details, "Watching something");
  // The list is ignored while its setting is off.
  h.api.configureDiscord({ ...h.config, useProfiles: false, profiles: [profile] });
  await h.advance();
  assert.equal(h.last().details, "How I Met Your Mother");
});

test("a saved profile without the newer fields still applies to its show", async () => {
  const h = harness();
  // The exact shape an older settings file holds: no ids, no language, no link site.
  const profile = {
    id: "tt9813792",
    name: "From",
    type: "series",
    hidden: false,
    showPoster: true,
    showName: true,
    showDescription: false,
    showLinks: true,
    showTimestamp: false,
  };
  h.api.configureDiscord({
    ...h.config,
    showDescription: true,
    showTimestamp: true,
    useProfiles: true,
    profiles: [profile],
  });
  h.api.setPlaybackPresence({
    title: "From",
    metaId: "tt9813792",
    posterUrl: "https://example.org/from.png",
    season: 1,
    episode: 3,
    episodeTitle: "Choosing",
    episodeDescription: "A long episode description.",
    paused: false,
    positionSec: 10,
    durationSec: 2400,
  });
  await h.advance();
  // The show's own choices win: no progress bar and no episode description.
  assert.equal(h.last().startTs, undefined);
  assert.equal(h.last().endTs, undefined);
  assert.notEqual(h.last().state, "A long episode description.");
  assert.equal(h.last().details, "Choosing");
});

test("a title profile matches its other ids and its exact name", async () => {
  const h = harness();
  const profile = {
    id: "kitsu:1",
    ids: ["kitsu:1", "mal:5114", "anilist:21"],
    name: "Cowboy Bebop",
    hidden: true,
    showPoster: true,
    showName: true,
    showDescription: false,
    showLinks: true,
    showTimestamp: true,
  };
  h.api.configureDiscord({ ...h.config, useProfiles: true, profiles: [profile] });
  // The IMDb id belongs to the same title, so the profile still applies.
  h.api.setBrowsePresence({ metaId: "tt0213338", name: "Cowboy Bebop", details: "Browsing" });
  await h.advance();
  assert.equal(h.lastCommand(), "discord_clear");
  // A playback with no id falls back to the name.
  h.api.setPlaybackPresence({
    title: "Cowboy Bebop",
    paused: false,
    positionSec: 0,
    durationSec: 1500,
  });
  await h.advance();
  assert.equal(h.lastCommand(), "discord_clear");
});

test("a profile finds a localized title by the poster it stores", async () => {
  const h = harness();
  const profile = {
    id: "tt9813792",
    ids: ["tt9813792"],
    name: "From",
    poster: "https://images.metahub.space/poster/small/tt9813792/img",
    hidden: true,
    showPoster: true,
    showName: true,
    showDescription: false,
    showLinks: true,
    showTimestamp: true,
  };
  h.api.configureDiscord({ ...h.config, useProfiles: true, profiles: [profile] });
  // Another id and another language: the stored poster still names the entry.
  h.api.setBrowsePresence({
    metaId: "tmdb:tv:111012",
    name: "من",
    details: "Browsing",
    largeImage: "https://images.metahub.space/poster/small/tt9813792/img",
  });
  await h.advance();
  assert.equal(h.lastCommand(), "discord_clear");
});

test("a title profile can set its own link site, language and website button", async () => {
  const h = harness();
  const profile = {
    id: "tt0460649",
    ids: ["tt0460649"],
    name: "How I Met Your Mother",
    hidden: false,
    showWhenPaused: true,
    showPoster: true,
    showName: true,
    showDescription: false,
    showLinks: true,
    showTimestamp: true,
    showWebsiteButton: false,
    showWishlist: false,
    language: "ar",
    linkSite: "simkl",
  };
  h.api.configureDiscord({ ...h.config, useProfiles: true, profiles: [profile] });
  h.api.setPlaybackPresence({
    title: "How I Met Your Mother",
    metaId: "tt0460649",
    imdbUrl: "https://www.imdb.com/title/tt0460649/",
    simklUrl: "https://api.simkl.com/redirect?to=simkl&imdb=tt0460649",
    paused: false,
    positionSec: 0,
    durationSec: 1200,
  });
  await h.advance();
  assert.equal(h.last().buttons.length, 1);
  assert.match(h.last().buttons[0].url, /simkl/);
  assert.equal(h.last().buttons[0].label, "SIMKL عرض على");
  // The card text follows the title's own language, so it is not the English label.
  assert.notEqual(h.last().buttons[0].label, "View on SIMKL");
});

test("square posters keep the whole image inside a square frame", async () => {
  const h = harness();
  h.api.configureDiscord({ ...h.config, squarePosters: true });
  h.api.setBrowsePresence({
    name: "Movie",
    details: "Browsing Movie",
    largeImage: "https://image.tmdb.org/t/p/w500/abc.jpg",
  });
  await h.advance();
  const url = h.last().posterUrl;
  assert.match(url, /^https:\/\/wsrv\.nl\/\?url=/);
  assert.match(url, /w=512&h=512&fit=contain/);
  assert.equal(url.length <= 256, true);
  h.api.configureDiscord({ ...h.config, squarePosters: false });
  await h.advance();
  assert.equal(h.last().posterUrl, "https://image.tmdb.org/t/p/w500/abc.jpg");
});

test("wishlist line appears on a browsed title on the watchlist", async () => {
  const h = harness();
  h.api.configureDiscord({ ...h.config, showWishlist: true });
  h.api.setBrowsePresence({ name: "Movie", details: "Browsing Movie", inWishlist: true });
  await h.advance();
  assert.match(h.last().state, /On your wishlist/);
  h.api.configureDiscord({ ...h.config, showWishlist: false });
  await h.advance();
  assert.equal(h.last().state, undefined);
});

test("privacy and video / watch-party precedence remain intact", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setReadingPresence(h.manga);
  h.api.setMusicPresence(h.song);
  await h.advance();
  h.api.configureDiscord({ ...h.config, hideTitle: true });
  await h.advance();
  assert.equal(h.last().details, "Reading | Listening");
  assert.equal(h.last().posterUrl, undefined);
  h.api.configureDiscord({ ...h.config, showMusic: false });
  await h.advance();
  assert.equal(h.last().details, "Berserk");
  h.api.configureDiscord(h.config);
  h.api.setPlaybackPresence({ title: "Movie", paused: false, positionSec: 0, durationSec: 120 });
  await h.advance();
  assert.equal(h.last().details, "Movie");
  h.api.setPlaybackPresence(null);
  h.api.setPartyPresence({ id: "party", size: 2 });
  await h.advance();
  assert.match(h.last().details, /^Watch Party/);
});

test("private reader clears RPC immediately and prevents every fallback until exit", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setBrowsePresence({ details: "Browsing manga" });
  await h.advance();
  assert.equal(h.last().details, "Browsing manga");
  h.api.setReadingPresence(h.manga);
  await h.advance();
  assert.equal(h.last().details, "Berserk");
  h.api.setPrivateReaderPresence(true);
  await h.advance(0);
  assert.equal(h.lastCommand(), "discord_clear");
  const count = h.sentCount();
  h.api.setReadingPresence({ ...h.manga, page: 14 });
  h.api.setBrowsePresence({ details: "Browsing manga" });
  h.api.setMusicPresence(h.song);
  h.api.setPartyPresence({ id: "party", size: 2 });
  await h.advance(10000);
  assert.equal(h.sentCount(), count);
  h.api.setMusicPresence(null);
  h.api.setPartyPresence(null);
  h.api.setPrivateReaderPresence(false);
  await h.advance();
  assert.equal(h.last().details, "Browsing manga");
  h.api.setPrivateReaderPresence(true);
  await h.advance(0);
  assert.equal(h.lastCommand(), "discord_clear");
  h.api.setPrivateReaderPresence(false);
  h.api.setReadingPresence({ ...h.manga, page: 15 });
  await h.advance();
  assert.equal(h.last().details, "Berserk");
  assert.match(h.last().state, /Page 15\/24/);
});

test("a title profile never applies to another title with a similar name", async () => {
  const h = harness();
  const profile = {
    id: "tt1160419",
    ids: ["tt1160419"],
    name: "Dune",
    hidden: true,
    showPoster: true,
    showName: true,
    showDescription: false,
    showLinks: true,
    showTimestamp: true,
  };
  h.api.configureDiscord({ ...h.config, useProfiles: true, profiles: [profile] });
  for (const [metaId, name] of [
    ["tmdb:movie:693134", "Dune: Part Two"],
    [undefined, "Dune Messiah"],
    ["tt0087182", "Dune"],
  ]) {
    h.api.setBrowsePresence({ metaId, name, details: `Browsing ${metaId} ${name}` });
    await h.advance();
    assert.equal(h.lastCommand(), "discord_set_presence", name);
  }
});

test("only public artwork goes through the square poster service", async () => {
  const h = harness();
  h.api.configureDiscord({ ...h.config, squarePosters: true });
  for (const largeImage of [
    "https://api.ratingposterdb.com/my-key/imdb/poster-default/tt1160419.jpg",
    "https://image.tmdb.org/t/p/w500/abc.jpg?token=secret",
    "https://posters.example.test/abc.jpg",
  ]) {
    h.api.setBrowsePresence({ name: "Movie", details: largeImage, largeImage });
    await h.advance();
    assert.equal(h.last().posterUrl, largeImage);
  }
});

test("an episode names the show, episode and keeps the cover title and year", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  const watching = {
    title: "Severance",
    subtitle: "S1 E2 · Half Loop",
    episodeTitle: "Half Loop",
    year: "2022",
    season: 1,
    episode: 2,
    paused: false,
    positionSec: 60,
    durationSec: 3000,
  };
  h.api.setPlaybackPresence(watching);
  await h.advance();
  assert.equal(h.last().name, "Severance");
  assert.equal(h.last().statusDisplayType, "name");
  assert.equal(h.last().details, "Half Loop");
  assert.equal(h.last().largeText, "Severance (2022)");

  h.api.setPlaybackPresence({ ...watching, title: "A".repeat(200) });
  await h.advance(20_000);
  assert.ok(Array.from(h.last().name).length <= 128);
  assert.ok(h.last().largeText.startsWith("A".repeat(100)));
  assert.ok(!h.last().largeText.startsWith("Season "));
});

test("a playing episode's second button is Get Harbor, and its badge opens the episode", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setPlaybackPresence({
    title: "Severance",
    season: 1,
    episode: 2,
    imdbUrl: "https://www.imdb.com/title/tt11280740/",
    episodeImdbUrl: "https://www.imdb.com/title/tt11650328/",
    paused: false,
    positionSec: 60,
    durationSec: 3000,
  });
  await h.advance();
  const { buttons, smallUrl } = h.last();
  assert.deepEqual(
    Array.from(buttons, (button) => [button.label, button.url]),
    [
      ["View on IMDb", "https://www.imdb.com/title/tt11280740/"],
      ["Get Harbor", "https://harborcommunity.site"],
    ],
  );
  assert.equal(smallUrl, "https://www.imdb.com/title/tt11650328/");

  h.api.configureDiscord({ ...h.config, showWebsiteButton: false });
  await h.advance(20_000);
  assert.match(h.last().buttons[1].url, /tt11650328/);
});

test("reading-only shows progress and chapter name; music keeps progress in cover text", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setReadingPresence({ ...h.manga, chapterName: "The Promise" });
  await h.advance();
  assert.equal(h.last().details, "Berserk");
  assert.equal(h.last().state, "Chapter 42, Page 12/24 | The Promise");
  assert.equal(h.last().largeText, "Berserk");
  h.api.setMusicPresence(h.song);
  await h.advance();
  assert.equal(h.last().name, undefined);
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.equal(h.last().state, "The Promise");
  assert.equal(h.last().largeText, "Chapter 42 \u00b7 Page 12/24");
  assert.equal(h.last().smallText, "Blinding Lights | The Weeknd");
  h.api.setReadingPresence({ ...h.manga, page: 13 });
  await h.advance();
  assert.equal(h.last().largeText, "Chapter 42 \u00b7 Page 13/24");
});

test("a two-page spread reports a page range in Discord", async () => {
  const h = harness();
  h.api.configureDiscord(h.config);
  h.api.setReadingPresence({ ...h.manga, page: 12, pageEnd: 13, chapterName: "The Promise" });
  await h.advance();
  assert.equal(h.last().state, "Chapter 42, Pages 12-13/24 | The Promise");
  assert.equal(h.last().largeText, "Berserk");
  h.api.setMusicPresence(h.song);
  await h.advance();
  assert.equal(h.last().details, "Berserk | Blinding Lights");
  assert.equal(h.last().state, "The Promise");
  assert.equal(h.last().largeText, "Chapter 42 \u00b7 Pages 12-13/24");
  h.api.setReadingPresence({ ...h.manga, page: 14, pageEnd: 14 });
  await h.advance();
  assert.equal(h.last().largeText, "Chapter 42 \u00b7 Page 14/24");
  h.api.setReadingPresence({ ...h.manga, page: 14, pageEnd: 15 });
  await h.advance();
  assert.equal(h.last().largeText, "Chapter 42 \u00b7 Pages 14-15/24");
  h.api.configureDiscord({ ...h.config, hideTitle: true });
  await h.advance();
  assert.equal(h.last().state, "Pages 14-15/24");
  h.api.setMusicPresence(null);
  await h.advance();
  assert.equal(h.last().state, "Pages 14-15/24");
});
