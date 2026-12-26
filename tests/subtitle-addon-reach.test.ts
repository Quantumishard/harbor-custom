// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readdirSync, readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { setImmediate as flush } from "node:timers/promises";
import type { Addon } from "../src/lib/addons.ts";
import { MANUAL_SUBTITLE_TIMEOUTS, searchSubtitles } from "../src/lib/subtitles/search.ts";
import { playingSubtitleQuery } from "../src/components/player/subtitle-menu/subtitle-context-store.ts";
import {
  filterTracksByPreferredLanguage,
  isKnownLanguage,
  isPlausibleLang,
} from "../src/lib/subtitles/language.ts";
import { subtitleLanguage } from "../src/lib/local-library/player-src.ts";

const src = readFileSync(
  new URL("../src/lib/subtitles/providers/addons.ts", import.meta.url),
  "utf8",
);

test("an addon that declares subtitles is never dropped for manifest metadata", () => {
  assert.match(src, /function declaresSubtitles/, "needs a resource-level check");
  assert.match(
    src,
    /if \(!declaresSubtitles\(addon\)\) return null;/,
    "only addons without the subtitles resource may be skipped",
  );
  const pick = src.slice(src.indexOf("function pickAddonId"), src.indexOf("function extraSegment"));
  const lastReturn = pick.lastIndexOf("return best;");
  assert.ok(lastReturn > 0, "pickAddonId must fall through to a best-effort id");
});

test("the strict manifest match is still tried first", () => {
  const pick = src.slice(src.indexOf("function pickAddonId"), src.indexOf("function extraSegment"));
  const strict = pick.indexOf("addonAccepts(addon");
  const permissive = pick.indexOf("declaresSubtitles(addon)");
  assert.ok(strict >= 0 && permissive >= 0);
  assert.ok(strict < permissive, "advertised ids must win before falling back");
});

test("addons providing no subtitles resource are still excluded", () => {
  assert.match(src, /if \(!declaresSubtitles\(addon\)\) return null;/);
});

const modal = readFileSync(
  new URL("../src/components/player/subtitle-menu/search-section.tsx", import.meta.url),
  "utf8",
);

test("the player subtitle modal passes the playing content ids to addons", () => {
  assert.match(modal, /\.\.\.playingSubtitleQuery\(playing\)/);
  const ids = playingSubtitleQuery({
    candidateIds: ["kitsu:1:2"],
    stremioId: "kitsu:1",
    filename: null,
  });
  assert.deepEqual(ids.candidateIds, ["kitsu:1:2"], "anime and non-imdb ids must reach addons");
  assert.equal(ids.stremioId, "kitsu:1", "stremioId is the addon fallback id");
});

test("the modal only reuses playing ids when the target is what is playing", () => {
  assert.match(modal, /isPlayingTarget\(tgt, playingTarget\) \? playbackContext : null/);
  assert.doesNotMatch(
    modal,
    /!isOverride \? playbackContext/,
    "isOverride is stale inside run(), the target must be compared directly",
  );
});

const source = readFileSync(
  new URL("../src/lib/subtitles/addon-source.ts", import.meta.url),
  "utf8",
);

test("one slow addon manifest cannot drop every other local addon", () => {
  assert.doesNotMatch(
    source,
    /withSubtitleTimeout\(\s*Promise\.all\(/,
    "a shared timeout around Promise.all loses all locals when one hangs",
  );
  assert.match(source, /localOnly\.map\(\(l\): Promise<Addon \| null> =>/);
});

test("a cached manifest resolves without any network wait", () => {
  assert.match(source, /if \(l\.manifest\)\s*return Promise\.resolve\(/);
});

const fetchIntoPlayer = readFileSync(
  new URL("../src/lib/subtitles/fetch-into-player.ts", import.meta.url),
  "utf8",
);
const subtitleMenu = readFileSync(
  new URL("../src/components/player/subtitle-menu.tsx", import.meta.url),
  "utf8",
);
const subtitleModal = readFileSync(
  new URL("../src/components/popups/subtitle-modal.tsx", import.meta.url),
  "utf8",
);
const subtitlePanelSize = readFileSync(
  new URL("../src/components/player/subtitle-menu/panel-size.ts", import.meta.url),
  "utf8",
);

function subtitleAddon(name: string): Addon {
  return {
    transportUrl: `https://${name}.example.test/u/config/manifest.json`,
    manifest: { id: name, name, resources: ["subtitles"], types: ["movie"] },
  };
}

const query = { imdbId: "tt1375666", filename: "Inception.mkv", langs: ["ar"] };
const options = {
  addons: [subtitleAddon("slow")],
  providers: { addons: true, opensubtitles: false },
  preferredLangs: ["ar"],
};

function tracks(label: string) {
  return Response.json({
    subtitles: [
      {
        id: label,
        url: `https://cdn.example.test/${label}.srt`,
        lang: "ara",
        label,
        encoding: "windows-1256",
      },
    ],
  });
}

test("a slow addon can return file-specific tracks after fallback starts while others stream in", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", (url: string) => {
    requests.push(url);
    if (url.includes("fast.example.test")) return Promise.resolve(tracks("fast"));
    return new Promise<Response>((resolve) => {
      if (url.includes("filename=")) setTimeout(() => resolve(tracks("hinted")), 9_000);
    });
  });
  const partial: number[] = [];
  const search = searchSubtitles(query, {
    ...options,
    ...MANUAL_SUBTITLE_TIMEOUTS,
    addons: [...options.addons, subtitleAddon("fast")],
    onPartial: (rows) => partial.push(rows.length),
  });
  await flush();
  assert.deepEqual(partial, [1]);
  t.mock.timers.tick(4_000);
  await flush();
  assert.deepEqual(
    requests.filter((url) => url.includes("slow.example.test")),
    [
      "https://slow.example.test/u/config/subtitles/movie/tt1375666/filename=Inception.mkv.json",
      "https://slow.example.test/u/config/subtitles/movie/tt1375666.json",
    ],
  );
  t.mock.timers.tick(5_000);
  await flush();
  assert.deepEqual(partial, [1, 2]);
  const rows = await search;
  assert.equal(rows.find((row) => row.label === "hinted")?.lang, "ar");
  assert.equal(rows.find((row) => row.label === "hinted")?.encoding, "windows-1256");
});

test("an empty fallback cannot discard an in-flight filename match", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", (url: string) =>
    url.includes("filename=")
      ? new Promise<Response>((resolve) => setTimeout(() => resolve(tracks("hinted")), 7_690))
      : Promise.resolve(Response.json({ subtitles: [] })),
  );
  const search = searchSubtitles(query, { ...options, timeoutMs: 8_000 });
  t.mock.timers.tick(2_666);
  await flush();
  t.mock.timers.tick(5_024);
  assert.equal((await search)[0]?.label, "hinted");
});

test("a filename match that answers after the bare request still wins", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(
    globalThis,
    "fetch",
    (url: string) =>
      new Promise<Response>((resolve) => {
        const hinted = url.includes("filename=");
        setTimeout(() => resolve(tracks(hinted ? "hinted" : "bare")), hinted ? 6_000 : 500);
      }),
  );
  const search = searchSubtitles(query, options);
  t.mock.timers.tick(4_000);
  await flush();
  t.mock.timers.tick(500);
  await flush();
  t.mock.timers.tick(1_500);
  assert.deepEqual(
    (await search).map((row) => row.label),
    ["hinted"],
  );
});

test("bare rows stand in when the filename request comes back empty", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(
    globalThis,
    "fetch",
    (url: string) =>
      new Promise<Response>((resolve) => {
        const hinted = url.includes("filename=");
        const body = hinted ? Response.json({ subtitles: [] }) : tracks("bare");
        setTimeout(() => resolve(body), hinted ? 6_000 : 500);
      }),
  );
  const search = searchSubtitles(query, options);
  t.mock.timers.tick(4_000);
  await flush();
  t.mock.timers.tick(500);
  await flush();
  t.mock.timers.tick(1_500);
  assert.deepEqual(
    (await search).map((row) => row.label),
    ["bare"],
  );
});

test("a stalled filename request holds the bare rows back only for a short grace", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", (url: string) =>
    url.includes("filename=") ? new Promise(() => {}) : Promise.resolve(tracks("bare")),
  );
  let settled = false;
  const search = searchSubtitles(query, options).finally(() => {
    settled = true;
  });
  t.mock.timers.tick(4_000);
  await flush();
  t.mock.timers.tick(2_999);
  await flush();
  assert.equal(settled, false, "the filename request keeps a short chance after the bare rows");
  t.mock.timers.tick(1);
  await flush();
  assert.equal(settled, true, "7 s, not the 16 s addon deadline");
  assert.equal((await search)[0]?.label, "bare");
});

test("a filename match that comes after the grace loses to the bare rows", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(
    globalThis,
    "fetch",
    (url: string) =>
      new Promise<Response>((resolve) => {
        const hinted = url.includes("filename=");
        setTimeout(() => resolve(tracks(hinted ? "hinted" : "bare")), hinted ? 9_000 : 500);
      }),
  );
  const search = searchSubtitles(query, options);
  t.mock.timers.tick(4_000);
  await flush();
  t.mock.timers.tick(500);
  await flush();
  t.mock.timers.tick(3_000);
  await flush();
  assert.deepEqual(
    (await search).map((row) => row.label),
    ["bare"],
  );
});

const rowsIn = (langs: Record<string, string>) =>
  Response.json({
    subtitles: Object.entries(langs).map(([label, lang]) => ({
      id: label,
      url: `https://cdn.example.test/${label}.srt`,
      lang,
      label,
    })),
  });

test("a file-matched reply without the user's language is joined by the plain rows", async (t) => {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", (url: string) => {
    requests.push(url);
    return Promise.resolve(
      url.includes("filename=")
        ? rowsIn({ matched: "spa", both: "ger" })
        : rowsIn({ both: "ger", plain: "ara" }),
    );
  });
  const rows = await searchSubtitles(query, options);
  assert.equal(requests.length, 2);
  assert.deepEqual(rows.map((row) => row.label).sort(), ["both", "matched", "plain"]);
});

test("a file-matched row that cannot be loaded does not stand in for the plain rows", async (t) => {
  for (const url of ["", "javascript:alert(1)"]) {
    const fetch = t.mock.method(globalThis, "fetch", (address: string) =>
      Promise.resolve(
        address.includes("filename=")
          ? Response.json({ subtitles: [{ id: "broken", url, lang: "ara" }] })
          : rowsIn({ plain: "ara" }),
      ),
    );
    assert.deepEqual(
      (await searchSubtitles(query, options)).map((row) => row.label),
      ["plain"],
    );
    fetch.mock.restore();
  }
});

test("a file-matched reply in the user's language needs no plain request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () =>
    Promise.resolve(rowsIn({ other: "spa", matched: "ara" })),
  );
  assert.equal((await searchSubtitles(query, options)).length, 2);
  assert.equal(fetch.mock.callCount(), 1);
});

test("without a preferred language any file-matched reply is enough", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () =>
    Promise.resolve(rowsIn({ matched: "spa" })),
  );
  await searchSubtitles({ ...query, langs: [] }, { ...options, preferredLangs: [] });
  assert.equal(fetch.mock.callCount(), 1);
});

for (const delay of [0, 6_000]) {
  test(`file-matched rows after ${delay} ms survive a plain request that never answers`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
    t.mock.method(globalThis, "fetch", (url: string) =>
      url.includes("filename=")
        ? new Promise<Response>((resolve) =>
            setTimeout(() => resolve(rowsIn({ matched: "spa" })), delay),
          )
        : new Promise(() => {}),
    );
    const search = searchSubtitles(query, options);
    for (let ms = 0; ms < 16_000; ms += 500) {
      t.mock.timers.tick(500);
      await flush();
    }
    assert.deepEqual(
      (await search).map((row) => row.label),
      ["matched"],
    );
  });
}

test("a late file-matched reply without the user's language keeps the plain rows", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(
    globalThis,
    "fetch",
    (url: string) =>
      new Promise<Response>((resolve) => {
        const hinted = url.includes("filename=");
        const body = hinted ? rowsIn({ matched: "spa" }) : rowsIn({ plain: "ara" });
        setTimeout(() => resolve(body), hinted ? 6_000 : 500);
      }),
  );
  const search = searchSubtitles(query, options);
  for (let ms = 0; ms < 8_000; ms += 500) {
    t.mock.timers.tick(500);
    await flush();
  }
  assert.deepEqual((await search).map((row) => row.label).sort(), ["matched", "plain"]);
});

const animeQuery = {
  ...query,
  imdbId: null,
  candidateIds: ["kitsu:100:1", "tt123:1:1"],
  season: 1,
  episode: 1,
};
const animeOptions = {
  ...options,
  addons: [
    {
      ...subtitleAddon("anime"),
      manifest: { ...subtitleAddon("anime").manifest, types: ["series"] },
    },
  ],
};
const labels = (rows: { label?: string }[]) => rows.map((row) => row.label).sort();

test("an id without the user's language is followed by the title's other ids", async (t) => {
  for (const filename of [query.filename, undefined]) {
    const requests: string[] = [];
    const fetch = t.mock.method(globalThis, "fetch", (url: string) => {
      requests.push(url);
      return Promise.resolve(
        url.includes("kitsu") ? rowsIn({ spanish: "spa" }) : rowsIn({ arabic: "ara" }),
      );
    });
    const rows = await searchSubtitles({ ...animeQuery, filename }, animeOptions);
    assert.deepEqual(labels(rows), ["arabic", "spanish"]);
    assert.match(requests.at(-1) ?? "", /tt123:1:1|tt123%3A1%3A1/);
    fetch.mock.restore();
  }
});

test("an id with the user's language is the only one asked", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () =>
    Promise.resolve(rowsIn({ arabic: "ara" })),
  );
  assert.deepEqual(labels(await searchSubtitles(animeQuery, animeOptions)), ["arabic"]);
  assert.equal(fetch.mock.callCount(), 1);
});

test("an id whose rows cannot be loaded is followed by the title's other ids", async (t) => {
  t.mock.method(globalThis, "fetch", (url: string) =>
    Promise.resolve(
      url.includes("kitsu")
        ? Response.json({ subtitles: [{ id: "broken", url: "javascript:alert(1)", lang: "ara" }] })
        : rowsIn({ arabic: "ara" }),
    ),
  );
  assert.deepEqual(labels(await searchSubtitles(animeQuery, animeOptions)), ["arabic"]);
});

test("rows of the first id survive when the other id has none or never answers", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  for (const other of [() => Promise.resolve(rowsIn({})), () => new Promise(() => {})]) {
    const fetch = t.mock.method(globalThis, "fetch", (url: string) =>
      url.includes("kitsu") ? Promise.resolve(rowsIn({ spanish: "spa" })) : other(),
    );
    const search = searchSubtitles(animeQuery, animeOptions);
    for (let ms = 0; ms < 16_000; ms += 500) {
      await flush();
      t.mock.timers.tick(500);
    }
    assert.deepEqual(labels(await search), ["spanish"]);
    fetch.mock.restore();
  }
});

const settle = async () => {
  for (let i = 0; i < 8; i += 1) await flush();
};

test("rows of the first id wait at most 3 s for the title's other ids", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const candidateIds = [...animeQuery.candidateIds, "mal:200:1"];
  for (const plainAddonFallback of [true, false]) {
    const requests: string[] = [];
    const fetch = t.mock.method(globalThis, "fetch", (url: string) => {
      requests.push(url);
      return url.includes("kitsu")
        ? Promise.resolve(rowsIn({ spanish: "spa" }))
        : new Promise((resolve) => setTimeout(() => resolve(rowsIn({})), 5_000));
    });
    let settled = false;
    const search = searchSubtitles(
      { ...animeQuery, candidateIds },
      { ...animeOptions, plainAddonFallback },
    ).finally(() => {
      settled = true;
    });
    await settle();
    for (let ms = 0; ms < 2_500; ms += 500) {
      t.mock.timers.tick(500);
      await settle();
    }
    assert.equal(settled, false);
    t.mock.timers.tick(500);
    await settle();
    assert.equal(settled, true, `plain fallback ${plainAddonFallback}`);
    assert.deepEqual(labels(await search), ["spanish"]);
    t.mock.timers.tick(10_000);
    await settle();
    assert.ok(!requests.some((url) => url.includes("mal")), "no request once the wait is over");
    fetch.mock.restore();
  }
});

test("a second id in another language does not restart the wait", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", (url: string) => {
    if (url.includes("kitsu")) return Promise.resolve(rowsIn({ spanish: "spa" }));
    if (url.includes("mal")) return new Promise(() => {});
    return new Promise((resolve) => setTimeout(() => resolve(rowsIn({ german: "ger" })), 2_000));
  });
  let settled = false;
  const search = searchSubtitles(
    { ...animeQuery, candidateIds: [...animeQuery.candidateIds, "mal:200:1"] },
    { ...animeOptions, plainAddonFallback: false },
  ).finally(() => {
    settled = true;
  });
  await settle();
  for (let ms = 0; ms < 3_000; ms += 500) {
    t.mock.timers.tick(500);
    await settle();
  }
  assert.equal(settled, true);
  assert.deepEqual(labels(await search), ["german", "spanish"]);
});

test("the third id is asked when the second has nothing", async (t) => {
  t.mock.method(globalThis, "fetch", (url: string) => {
    if (url.includes("kitsu")) return Promise.resolve(rowsIn({ spanish: "spa" }));
    return Promise.resolve(url.includes("mal") ? rowsIn({ arabic: "ara" }) : rowsIn({}));
  });
  const candidateIds = [...animeQuery.candidateIds, "mal:200:1"];
  const rows = await searchSubtitles({ ...animeQuery, candidateIds }, animeOptions);
  assert.deepEqual(labels(rows), ["arabic", "spanish"]);
});

test("rows that cannot be loaded do not shorten the wait for the other ids", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", (url: string) =>
    url.includes("kitsu")
      ? Promise.resolve(
          Response.json({ subtitles: [{ id: "broken", url: "javascript:alert(1)", lang: "ara" }] }),
        )
      : new Promise((resolve) => setTimeout(() => resolve(rowsIn({ arabic: "ara" })), 5_000)),
  );
  const search = searchSubtitles(animeQuery, animeOptions);
  for (let ms = 0; ms < 16_000; ms += 500) {
    await settle();
    t.mock.timers.tick(500);
  }
  assert.deepEqual(labels(await search), ["arabic"]);
});

test("the end of the wait keeps the user's language that the other id has already returned", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", (url: string) => {
    if (url.includes("kitsu")) return Promise.resolve(rowsIn({ spanish: "spa" }));
    if (url.includes("filename=")) return new Promise(() => {});
    return new Promise((resolve) => setTimeout(() => resolve(rowsIn({ arabic: "ara" })), 1_000));
  });
  const search = searchSubtitles(animeQuery, animeOptions);
  for (let ms = 0; ms < 3_000; ms += 500) {
    await settle();
    t.mock.timers.tick(500);
  }
  assert.deepEqual(labels(await search), ["arabic", "spanish"]);
});

test("a search without the plain fallback sends each addon only the request with file details", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const fetch = t.mock.method(globalThis, "fetch", () => new Promise(() => {}));
  const search = searchSubtitles(query, { ...options, plainAddonFallback: false });
  t.mock.timers.tick(10_000);
  await flush();
  assert.equal(fetch.mock.callCount(), 1);
  assert.match(String(fetch.mock.calls[0].arguments[0]), /filename=Inception\.mkv/);
  t.mock.timers.tick(6_000);
  assert.deepEqual(await search, []);
});

test("both requests share the original addon deadline", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const fetch = t.mock.method(globalThis, "fetch", () => new Promise(() => {}));
  const search = searchSubtitles(query, { ...options, timeoutMs: 6_000 });
  t.mock.timers.tick(2_000);
  await flush();
  assert.equal(fetch.mock.callCount(), 2);
  t.mock.timers.tick(4_000);
  assert.deepEqual(await search, []);
});

test("automatic subtitle loading limits each preferred language independently", () => {
  assert.match(fetchIntoPlayer, /const EXTRA_TRACKS_PER_LANGUAGE = 15/);
  assert.match(fetchIntoPlayer, /spreadBySourcePerLanguage\(/);
  assert.match(
    fetchIntoPlayer,
    /spreadBySourcePerLanguage\(eagerPool, consumed, EXTRA_TRACKS_PER_LANGUAGE\)/,
  );
});

test("the subtitle menu only keeps configured languages", () => {
  const tracks = [
    { id: "en", lang: "eng" },
    { id: "ar", lang: "Arabic" },
    { id: "es", lang: "spa" },
    { id: "fr", lang: "French" },
    { id: "untagged" },
  ];
  assert.deepEqual(
    filterTracksByPreferredLanguage(tracks, ["English", "Arabic"]).map((track) => track.id),
    ["en", "ar", "untagged"],
  );
});

test("release suffixes are not mistaken for subtitle language tags", () => {
  assert.equal(isKnownLanguage("eng"), true);
  assert.equal(isKnownLanguage("en"), true);
  assert.equal(isKnownLanguage("in"), true);
  const video = "/movies/The.Imitation.Game.2014-Pahe.in.mkv";
  assert.equal(subtitleLanguage(video, "/movies/The.Imitation.Game.2014-Pahe.in.srt"), undefined);
  assert.equal(subtitleLanguage(video, "/movies/The.Imitation.Game.2014-Pahe.in.en.srt"), "en");
  assert.equal(subtitleLanguage(video, "/movies/The.Imitation.Game.2014-Pahe.in.in.srt"), "id");
});

test("a long generated translation offer survives the addon language filter", () => {
  // SubMaker's target list includes labels far beyond the short-label cap
  // ("Spanish (Latin America) (SPN)"); dropping them hid the offer entirely.
  assert.equal(isPlausibleLang("Make Spanish (Latin America) (SPN)"), true);
  assert.equal(isPlausibleLang("Make Spanish (Latin America)"), true);
  assert.equal(isPlausibleLang("Make Chinese (Simplified)"), true);
  assert.equal(isPlausibleLang("Make Portuguese (Brazil)"), true);
  assert.equal(isPlausibleLang("Make Spanish (ESP)"), true);
  assert.equal(isPlausibleLang("Translation failed, try again"), false);
  assert.equal(isPlausibleLang("x".repeat(65)), false);
});

test("the configured languages reach the separate subtitle popup", () => {
  assert.match(
    subtitleMenu,
    /buildOverlayState\(propsRef\.current, preferredLanguages, subtitleContext\)/,
  );
  assert.match(subtitleModal, /preferredLanguages=\{state\.preferredLanguages\}/);
});

test("subtitle popup fills compact players while staying above the controls", () => {
  assert.match(subtitleMenu, /fixed end-14 bottom-\[150px\]/);
  assert.match(subtitleModal, /mb-\[84px\] me-\[56px\]/);
  assert.match(
    subtitleMenu,
    /<ResizableSubtitlePanel className="player-subtitle-panel fixed end-14/,
  );
  assert.match(
    subtitlePanelSize,
    /DEFAULT_SUBTITLE_PANEL_SIZE[^=]*= \{ width: 560, height: 460 \}/,
  );
  assert.doesNotMatch(subtitleMenu, /flex h-\[460px\].*w-\[560px\]/);
  assert.doesNotMatch(subtitleModal, /me-\[120px\]/);
});

test("every anchored player popup shares one anchor", () => {
  const root = new URL("../src/components/player/", import.meta.url);
  const drifted: string[] = [];
  const walk = (dir: URL) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        walk(new URL(`${e.name}/`, dir));
      } else if (e.name.endsWith(".tsx")) {
        const at = new URL(e.name, dir);
        const src = readFileSync(at, "utf8");
        const hit = src.match(/fixed end-\S+ bottom-\[\d+px\]/);
        if (hit && hit[0] !== "fixed end-14 bottom-[150px]") drifted.push(`${e.name} ${hit[0]}`);
      }
    }
  };
  walk(root);
  assert.deepEqual(drifted, []);
});

test("a plain request that hangs holds usable file-matched rows back only for a short grace", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", (url: string) =>
    url.includes("filename=")
      ? Promise.resolve(rowsIn({ matched: "spa" }))
      : new Promise<Response>(() => {}),
  );
  let rows: string[] | null = null;
  const search = searchSubtitles(query, options).then((found) => {
    rows = found.map((row) => row.label);
  });
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(2_999);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(rows, null);
  t.mock.timers.tick(1);
  await search;
  assert.deepEqual(rows, ["matched"]);
});
