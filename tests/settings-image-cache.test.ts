import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as adultFilter from "../src/lib/settings/adult-filter";
import * as seekStep from "../src/lib/seek-step.ts";
import * as language from "../src/lib/subtitles/language.ts";
import * as uiLanguages from "../src/lib/i18n/languages.ts";
import * as titleProfiles from "../src/lib/discord/title-profiles.ts";
import {
  newScreensaverBackdrop,
  newScreensaverMedia,
  sanitizeScreensaverMedia,
  screensaverMediaSrc,
  screensaverThumbnailSrc,
} from "../src/lib/screensaver/media.ts";
import * as controllerCursor from "../src/lib/gamepad/cursor.ts";
import * as monitors from "../src/lib/monitors.ts";
import * as relayVersion from "../src/lib/together/relay-version.ts";

function fixture(android: "phone" | "tv" | "dual" | null = null) {
  const data = new Map<string, string>();
  let playlists: Array<{ kind: string }> = [];
  let adoptionWorks = false;
  let adoptionAttempts = 0;
  const storage = { getItem: (key: string) => data.get(key) ?? null };
  const identity = (value: unknown) => value;
  const dependencies: Record<string, unknown> = {
    "@/lib/platform": {
      isWindowsDesktop: () => false,
      isAndroid: () => android !== null,
      isTvBuild: () => android === "dual",
      usesAndroidMpv: () => android === "phone" || android === "dual",
    },
    "@/lib/theme": {
      DEFAULT_THEME: { preset: "cool-grey", fontPair: "sentient-switzer", backgroundDim: 0.65 },
      FONT_PAIRS: { "sentient-switzer": {} },
      isKnownPreset: () => true,
    },
    "@/lib/subtitles/language": language,
    "@/lib/i18n/languages": uiLanguages,
    "@/lib/discord/title-profiles": titleProfiles,
    "@/lib/player/audio-language": { ORIGINAL_AUDIO_LANG: "Original" },
    "@/lib/screensaver/media": { sanitizeScreensaverMedia },
    "@/lib/seek-step": seekStep,
    "@/lib/ai-models": { migrateModelId: identity, providerTabFor: () => "openrouter" },
    "@/lib/local-time": {
      DEFAULT_FULLSCREEN_CLOCK_SIZE_PX: 18,
      sanitizeFullscreenClockFormat: identity,
      sanitizeFullscreenClockSize: identity,
      sanitizeFullscreenClockStyle: identity,
    },
    "@/lib/poster-backdrop-expansion": { normalizePosterCardSettings: () => ({}) },
    "@/lib/player/subtitle-offset": {
      sanitizeSubtitleOffsetPosition: identity,
      sanitizeSubtitleOffsetSize: identity,
    },
    "@/lib/player/buffer-profile": { sanitizeBufferSize: identity },
    "@/lib/gamepad/cursor": controllerCursor,
    "@/lib/monitors": monitors,
    "@/lib/together/relay-version": relayVersion,
    "@/lib/iptv/playlists-store": {
      readPlaylists: () => playlists,
      adoptLegacyPlaylists: () => {
        adoptionAttempts += 1;
        return adoptionWorks;
      },
    },
    "@/lib/library-groups": {
      normalizeLibraryGroups: identity,
      normalizeLibraryGroupSections: identity,
    },
  };
  function load(path: string): any {
    const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const module = { exports: {} };
    new Function("require", "module", "exports", "localStorage", compiled)(
      (name: string) => {
        if (name === "./adult-filter") return adultFilter;
        if (!(name in dependencies)) throw new Error(`Unexpected fixture dependency: ${name}`);
        return dependencies[name];
      },
      module,
      module.exports,
      storage,
    );
    return module.exports;
  }
  dependencies["./types"] = load("../src/lib/settings/types.ts");
  dependencies["./defaults"] = load("../src/lib/settings/defaults.ts");
  const settings = load(
    "../src/lib/settings/load.ts",
  ) as typeof import("../src/lib/settings/load.ts");
  dependencies["@/lib/settings/load"] = settings;
  const images = load(
    "../src/lib/providers/tmdb/tmdb-image-lang.ts",
  ) as typeof import("../src/lib/providers/tmdb/tmdb-image-lang.ts");
  const complete = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      _playlistsTabV1: true,
      seekBackStepSec: 10,
      seekForwardStepSec: 30,
      iptvPlaylists: [],
      ...extra,
    });
  return {
    data,
    settings,
    images,
    complete,
    setPlaylists: (next: typeof playlists) => {
      playlists = next;
    },
    permitAdoption: () => {
      adoptionWorks = true;
    },
    adoptionAttempts: () => adoptionAttempts,
  };
}

test("phone HDR defaults migrate once and preserve an explicit Force SDR choice", () => {
  const phone = fixture("phone");
  assert.equal(phone.settings.loadStoredSettings().playerHdrToSdr, false);
  phone.data.set("harbor.settings", phone.complete({ playerHdrToSdr: true }));
  const migrated = phone.settings.loadStoredSettings();
  assert.equal(migrated.playerHdrToSdr, false);
  phone.data.set("harbor.settings", JSON.stringify({ ...migrated, playerHdrToSdr: true }));
  assert.equal(phone.settings.loadStoredSettings().playerHdrToSdr, true);
  assert.equal(fixture("tv").settings.loadStoredSettings().playerHdrToSdr, true);
  assert.equal(fixture().settings.loadStoredSettings().playerHdrToSdr, true);
});

test("saved official relay URLs migrate while custom relays and disabled settings stay intact", () => {
  const f = fixture();
  for (const old of ["wss://pub.harbor.site", "https://pub.harbor.site/", "pub.harbor.site"]) {
    f.data.set("harbor.settings", f.complete({ togetherRelayUrl: old }));
    assert.equal(
      f.settings.loadStoredSettings().togetherRelayUrl,
      relayVersion.HARBOR_PUBLIC_RELAY,
    );
  }
  for (const relay of [
    "",
    "wss://custom.example.test/base",
    "wss://pub.harborcommunity.site.example.test",
  ]) {
    f.data.set("harbor.settings", f.complete({ togetherRelayUrl: relay }));
    assert.equal(f.settings.loadStoredSettings().togetherRelayUrl, relay);
  }
});

test("stored local subtitle folders preserve exact paths and reject non-string values", () => {
  const f = fixture();
  const folder = "/media/أفلام/字幕 ";
  f.data.set("harbor.settings", f.complete({ localSubtitleFolder: folder }));
  assert.equal(f.settings.loadStoredSettings().localSubtitleFolder, folder);
  for (const value of [undefined, null, 100, ["folder"]]) {
    f.data.set("harbor.settings", f.complete({ localSubtitleFolder: value }));
    assert.equal(f.settings.loadStoredSettings().localSubtitleFolder, "");
  }
});

test("remote artwork can be saved as an image screensaver without a file URL conversion", () => {
  const path = "https://image.tmdb.org/t/p/w780/example.jpg";
  const media = newScreensaverBackdrop(path, "Example Backdrop");
  assert.ok(media);
  assert.equal(media.path, path);
  assert.equal(media.name, "Example Backdrop");
  assert.equal(media.kind, "image");
  assert.ok(media.id);
  assert.equal(screensaverMediaSrc(path), "https://image.tmdb.org/t/p/original/example.jpg");
});

test("screensaver thumbnails request TMDB's small rendition only", () => {
  assert.equal(
    screensaverThumbnailSrc("https://image.tmdb.org/t/p/w780/backdrop.jpg"),
    "https://image.tmdb.org/t/p/w300/backdrop.jpg",
  );
  assert.equal(
    screensaverThumbnailSrc("https://image.tmdb.org/t/p/w500/backdrop.jpg"),
    "https://image.tmdb.org/t/p/w500/backdrop.jpg",
  );
});

test("unsafe screensaver sources are rejected before creation, restore and rendering", () => {
  const paths = [
    "http://image.tmdb.org/t/p/w780/a.jpg",
    "https://image.tmdb.org.example.test/t/p/w780/a.jpg",
    "https://user:pass@image.tmdb.org/t/p/w780/a.jpg",
    "https://image.tmdb.org/other/a.jpg",
    "https://image.tmdb.org/t/p/w780/a.mp4",
    "//example.test/a.jpg",
    "/\t/example.test/a.jpg",
    "data:image/png,bad.jpg",
    " https://example.test/a.jpg",
  ];
  for (const path of paths) {
    assert.equal(newScreensaverBackdrop(path, "Example"), null);
    assert.equal(newScreensaverMedia(path), null);
    assert.equal(screensaverMediaSrc(path), null);
    assert.equal(screensaverThumbnailSrc(path), null);
  }
  const path = "https://image.tmdb.org/t/p/w780/a.jpg";
  const good = { id: "good", path, kind: "image", name: "Example" };
  const f = fixture();
  f.data.set(
    "harbor.settings",
    f.complete({
      screensaverMedia: [
        ...paths.map((path) => ({ ...good, id: path, path })),
        { ...good, id: "video", kind: "video" },
        good,
      ],
    }),
  );
  assert.deepEqual(f.settings.loadStoredSettings().screensaverMedia, [good]);
});

test("screensaver media ignores duplicate or malformed stored entries", () => {
  const media = sanitizeScreensaverMedia([
    { id: "one", path: "C:/media/one.jpg", kind: "image", name: "One" },
    { id: "one", path: "C:/media/duplicate.jpg", kind: "image", name: "Duplicate" },
    { id: "two", path: "C:/media/two.jpg", kind: "unexpected" },
    { id: "three", path: "C:/media/bad.txt", kind: "unexpected" },
    { path: "C:/media/no-id.jpg", kind: "image" },
  ]);
  assert.deepEqual(media, [
    { id: "one", path: "C:/media/one.jpg", kind: "image", name: "One" },
    { id: "two", path: "C:/media/two.jpg", kind: "image", name: "two.jpg" },
  ]);
});

test("dark screensaver style and its optional clock are restored safely", () => {
  const f = fixture();
  f.data.set(
    "harbor.settings",
    f.complete({ screensaverStyle: "dark", screensaverDarkClock: true }),
  );
  let loaded = f.settings.loadStoredSettings();
  assert.equal(loaded.screensaverStyle, "dark");
  assert.equal(loaded.screensaverDarkClock, true);

  f.data.set(
    "harbor.settings",
    f.complete({ screensaverStyle: "dark", screensaverDarkClock: "yes" }),
  );
  loaded = f.settings.loadStoredSettings();
  assert.equal(loaded.screensaverStyle, "dark");
  assert.equal(loaded.screensaverDarkClock, false);
});

test("custom screensaver rotation accepts only the supported intervals", () => {
  const f = fixture();
  for (const interval of [0, 15, 30, 60, 180, 300, 600, 900]) {
    f.data.set("harbor.settings", f.complete({ screensaverRotationSec: interval }));
    assert.equal(f.settings.loadStoredSettings().screensaverRotationSec, interval);
  }
  for (const value of [90, "30", null, -30]) {
    f.data.set("harbor.settings", f.complete({ screensaverRotationSec: value }));
    assert.equal(f.settings.loadStoredSettings().screensaverRotationSec, 0);
  }
});

test("custom screensaver shuffle accepts only booleans", () => {
  const f = fixture();
  f.data.set("harbor.settings", f.complete({ screensaverShuffle: true }));
  assert.equal(f.settings.loadStoredSettings().screensaverShuffle, true);
  f.data.set("harbor.settings", f.complete({ screensaverShuffle: "yes" }));
  assert.equal(f.settings.loadStoredSettings().screensaverShuffle, false);
});

test("stored local subtitle pop-up positions preserve supported values and default to top", () => {
  const f = fixture();
  for (const value of ["center", "top", "top-left", "top-right"]) {
    f.data.set("harbor.settings", f.complete({ localSubtitleToastPosition: value }));
    assert.equal(f.settings.loadStoredSettings().localSubtitleToastPosition, value);
  }
  for (const value of [undefined, null, 10, "bottom-left"]) {
    f.data.set("harbor.settings", f.complete({ localSubtitleToastPosition: value }));
    assert.equal(f.settings.loadStoredSettings().localSubtitleToastPosition, "top");
  }
});

test("unchanged self-contained settings and image priorities reuse their cached values", () => {
  const f = fixture();
  f.data.set("harbor.settings", f.complete({ tmdbImageLangs: ["Arabic", "Original", "English"] }));
  assert.ok(f.settings.loadStoredSettings() === f.settings.loadStoredSettings());
  assert.ok(f.images.imageLangPriority() === f.images.imageLangPriority());
  assert.deepEqual(f.images.imageLangPriority(), ["ar", null, "en"]);
  assert.equal(f.images.imageLangParam("ja"), "ar,ja,null,en");
});

test("changed settings, profile keys, removal, and invalid JSON invalidate cached values", () => {
  const f = fixture();
  const raw = f.complete({ tmdbImageLangs: ["Arabic"] });
  f.data.set("harbor.settings.one", raw);
  f.data.set("harbor.settings.two", raw);
  const one = f.settings.loadStoredSettings("harbor.settings.one");
  const two = f.settings.loadStoredSettings("harbor.settings.two");
  assert.notEqual(one, two);
  f.data.set("harbor.settings", raw);
  const priority = f.images.imageLangPriority();
  f.data.set("harbor.settings", f.complete({ tmdbImageLangs: ["Japanese", "Original"] }));
  assert.deepEqual(f.images.imageLangPriority(), ["ja", null]);
  assert.notEqual(f.images.imageLangPriority(), priority);
  f.data.delete("harbor.settings");
  assert.deepEqual(f.images.imageLangPriority(), ["en", null]);
  f.data.set("harbor.settings", "invalid fixture JSON");
  assert.deepEqual(f.images.imageLangPriority(), ["en", null]);
  f.data.set("harbor.settings", raw);
  assert.deepEqual(f.images.imageLangPriority(), ["ar"]);
});

test("uncached legacy seek defaults remain live when their separate values change", () => {
  const f = fixture();
  for (const raw of [null, JSON.stringify({ _playlistsTabV1: true })]) {
    if (raw == null) f.data.delete("harbor.settings");
    else f.data.set("harbor.settings", raw);
    f.data.set("harbor.seek-step.back", "5");
    assert.equal(f.settings.loadStoredSettings().seekBackStepSec, 5);
    f.data.set("harbor.seek-step.back", "30");
    assert.equal(f.settings.loadStoredSettings().seekBackStepSec, 30);
  }
});

test("one malformed language or webhook entry keeps the rest of the saved settings", () => {
  const f = fixture();
  f.data.set(
    "harbor.settings",
    f.complete({
      seekForwardStepSec: 15,
      preferredSubLangs: ["en", null, 7, "el"],
      preferredAudioLangs: ["ja", null],
      webhookRules: [null, "rule", { id: "kept", channels: { discord: true } }],
    }),
  );
  const loaded = f.settings.loadStoredSettings();
  assert.equal(loaded.seekForwardStepSec, 15);
  assert.deepEqual(loaded.preferredSubLangs, ["English", "Greek"]);
  assert.deepEqual(loaded.preferredAudioLangs, ["Japanese"]);
  assert.deepEqual(
    loaded.webhookRules.map((rule) => [rule.id, rule.channels]),
    [["kept", { discord: true, telegram: false, desktop: false }]],
  );
  f.data.set("harbor.settings", f.complete({ seekForwardStepSec: 15, preferredSubLangs: "en" }));
  assert.equal(f.settings.loadStoredSettings().seekForwardStepSec, 15);
});

test("unfinished playlist migration rechecks current lists and retries failed adoption", () => {
  const f = fixture();
  f.data.set("harbor.settings", JSON.stringify({ showPlaylistsTab: false }));
  assert.equal(f.settings.loadStoredSettings().showPlaylistsTab, false);
  f.setPlaylists([{ kind: "m3u" }]);
  assert.equal(f.settings.loadStoredSettings().showPlaylistsTab, true);
  f.data.set("harbor.settings", f.complete({ iptvPlaylists: [{ id: "fixture" }] }));
  assert.equal(f.settings.loadStoredSettings().iptvPlaylists.length, 1);
  f.permitAdoption();
  assert.equal(f.settings.loadStoredSettings().iptvPlaylists.length, 0);
  assert.equal(f.adoptionAttempts(), 2);
});

test("image-language defaults, deduplication, and localization policy remain intact", () => {
  const f = fixture();
  f.data.set(
    "harbor.settings",
    f.complete({ tmdbImageLangs: ["Original", "Arabic", "ar", "Original"] }),
  );
  assert.deepEqual(f.images.imageLangPriority(), [null, "ar"]);
  assert.equal(f.images.imageLangParam("ja"), "ja,null,ar");
  assert.equal(f.images.shouldLocalizePosters(), true);
  f.data.set("harbor.settings", f.complete({ tmdbImageLangs: [], tmdbLanguage: "ar-SA" }));
  assert.deepEqual(f.images.imageLangPriority(), ["en", null]);
  assert.equal(f.images.shouldLocalizePosters(), true);
  f.data.set("harbor.settings", f.complete({ tmdbImageLangs: ["English"], tmdbLanguage: "en-US" }));
  assert.equal(f.images.shouldLocalizePosters(), false);
});

test("poster selection respects language, original, votes, and stable ties on every request", () => {
  const f = fixture();
  const options = [
    { file_path: "low", iso_639_1: "ja", vote_average: 1 },
    { file_path: "english", iso_639_1: "en", vote_average: 9 },
    { file_path: "plain", iso_639_1: null, vote_average: 10 },
    { file_path: "first", iso_639_1: "ja", vote_average: 8 },
    { file_path: "second", iso_639_1: "ja", vote_average: 8 },
  ];
  f.data.set("harbor.settings", f.complete({ tmdbImageLangs: ["Original", "English"] }));
  assert.equal(f.images.preferredImagePath(options, "ja"), "first");
  assert.equal(f.images.preferredImagePath(options, "ar"), "plain");
  f.data.set("harbor.settings", f.complete({ tmdbImageLangs: ["English", "Original"] }));
  assert.equal(f.images.preferredImagePath(options, "ja"), "english");
  assert.equal(f.images.preferredImagePath([], "ja"), undefined);
  assert.equal(options[0].file_path, "low");
});

test("dual-mode TV starts in Big Picture with Android HDR and respects Standard on restart", () => {
  const tv = fixture("dual");
  assert.equal(tv.settings.loadStoredSettings().bigPictureAutoStart, true);
  assert.equal(tv.settings.loadStoredSettings().playerHdrToSdr, false);
  tv.data.set("harbor.settings", tv.complete({ bigPictureAutoStart: false }));
  assert.equal(tv.settings.loadStoredSettings().bigPictureAutoStart, false);
  assert.equal(fixture("phone").settings.loadStoredSettings().bigPictureAutoStart, false);
});
