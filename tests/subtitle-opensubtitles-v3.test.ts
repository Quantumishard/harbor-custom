import assert from "node:assert/strict";
import test from "node:test";
import { searchOpenSubtitlesV3 } from "../src/lib/subtitles/providers/opensubtitles-v3.ts";
import { searchAddons } from "../src/lib/subtitles/providers/addons.ts";
import { mergeSubtitleRows } from "../src/lib/subtitles/result-rows.ts";
import { searchSubtitles } from "../src/lib/subtitles/search.ts";
import type { Addon } from "../src/lib/addons.ts";

// The fields of one row of a live opensubtitles-v3.strem.io reply (tt0133093, December 2026).
const liveRow = {
  id: "3372882",
  url: "https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file/1951976249",
  SubEncoding: "CP1252",
  lang: "eng",
  m: "i",
  g: "6",
  subtitleFileName: "The.Matrix.1999.720p.HDDVD.DTS.x264-ESiR.ENG.srt",
  movieReleaseName: "720p.HDDVD.DTS.x264-ESiR",
  releaseGroup: "ESiR",
  releaseFormat: "HD-DVD",
  fpsMilli: 23976,
  season: 0,
  episode: 0,
};

// safeFetch reads the page's host to decide on its web proxy; a desktop page has none.
Object.assign(globalThis, { window: { location: { hostname: "tauri.localhost" } } });

function reply(urls: string[]) {
  return (url: string) => {
    urls.push(url);
    return Promise.resolve(Response.json({ subtitles: [liveRow] }));
  };
}

const bareUrl = "https://opensubtitles-v3.strem.io/subtitles/movie/tt0133093.json";
const hashedUrl =
  "https://opensubtitles-v3.strem.io/subtitles/movie/tt0133093/videoHash=8e245d9679d31e12&videoSize=12909756.json";
const hashed = {
  imdbId: "tt0133093",
  videoHash: "8e245d9679d31e12",
  videoSize: 12_909_756,
  filename: "The.Matrix.1999.1080p.mkv",
};

test("OpenSubtitles gets the file's hash and size beside the plain request", async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", reply(urls));
  await searchOpenSubtitlesV3(hashed);
  assert.deepEqual(
    urls.sort(),
    [hashedUrl, bareUrl].sort(),
    "the name alone changes nothing there",
  );
});

test("a file name alone keeps OpenSubtitles' plain request", async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", reply(urls));
  await searchOpenSubtitlesV3({ imdbId: "tt0133093", filename: "The.Matrix.1999.1080p.mkv" });
  assert.deepEqual(urls, [bareUrl]);
});

test("a hash without a file name still reaches OpenSubtitles", async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", reply(urls));
  await searchOpenSubtitlesV3({ ...hashed, filename: undefined });
  assert.deepEqual(urls.sort(), [hashedUrl, bareUrl].sort());
});

test("a size without a hash keeps OpenSubtitles' plain request", async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", reply(urls));
  await searchOpenSubtitlesV3({ ...hashed, videoHash: undefined });
  assert.deepEqual(urls, [bareUrl]);
});

test("rows of the hash reply come first and a short hash reply loses no plain rows", async (t) => {
  const row = (id: string) => ({ ...liveRow, id, url: `https://subs.test/${id}.srt` });
  t.mock.method(globalThis, "fetch", (url: string) =>
    Promise.resolve(
      Response.json({
        subtitles: url === hashedUrl ? [row("h1"), row("both")] : [row("both"), row("p1")],
      }),
    ),
  );
  const rows = await searchOpenSubtitlesV3(hashed);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["os3:h1", "os3:both", "os3:p1"],
  );
});

test("a subtitle that the hash moved to another place is not listed twice", async (t) => {
  const row = (id: string) => ({ ...liveRow, id, url: `https://subs.test/${id}.srt` });
  t.mock.method(globalThis, "fetch", (url: string) =>
    Promise.resolve(
      Response.json({ subtitles: url === hashedUrl ? [row("b")] : [row("a"), row("b")] }),
    ),
  );
  const shown = await searchOpenSubtitlesV3({ ...hashed, videoHash: undefined });
  const found = await searchOpenSubtitlesV3(hashed);
  assert.deepEqual(
    mergeSubtitleRows(found, shown).map((r) => r.id),
    ["os3:b", "os3:a"],
  );
});

test("a stalled hash request keeps the plain rows after a short grace", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", (url: string) =>
    url === hashedUrl
      ? new Promise(() => {})
      : Promise.resolve(Response.json({ subtitles: [liveRow] })),
  );
  let rows: Awaited<ReturnType<typeof searchOpenSubtitlesV3>> | null = null;
  void searchOpenSubtitlesV3(hashed).then((r) => {
    rows = r;
  });
  for (let ms = 0; ms < 2_900; ms += 100) {
    t.mock.timers.tick(100);
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }
  assert.equal(rows, null, "the hash reply keeps a short chance");
  for (let ms = 0; ms < 300; ms += 100) {
    t.mock.timers.tick(100);
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }
  assert.deepEqual(
    rows?.map((r) => r.id),
    [`os3:${liveRow.id}`],
  );
});

test("a late plain reply is kept when the grace would run past the search deadline", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  t.mock.method(globalThis, "fetch", (url: string) =>
    url === hashedUrl
      ? new Promise(() => {})
      : new Promise<Response>((resolve) =>
          setTimeout(() => resolve(Response.json({ subtitles: [liveRow] })), 5_000),
        ),
  );
  let rows: Awaited<ReturnType<typeof searchSubtitles>> | null = null;
  void searchSubtitles(hashed, {
    timeoutMs: 7_000,
    providers: { opensubtitles: true, addons: false, wyzie: false },
    preferredLangs: ["en"],
  }).then((r) => {
    rows = r;
  });
  for (let ms = 0; ms < 7_100 && rows == null; ms += 100) {
    t.mock.timers.tick(100);
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }
  assert.deepEqual(
    rows?.map((r) => r.id),
    [`os3:${liveRow.id}`],
  );
});

for (const [name, hashReply, expected] of [
  ["a 404", () => new Response("", { status: 404 }), ["os3:plain"]],
  ["an empty list", () => Response.json({ subtitles: [] }), ["os3:plain"]],
  [
    "one row",
    () => Response.json({ subtitles: [{ ...liveRow, id: "h", url: "https://subs.test/h.srt" }] }),
    ["os3:h", "os3:plain"],
  ],
] as const) {
  test(`a quick hash reply with ${name} waits for slow plain rows`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
    const plainRow = { ...liveRow, id: "plain" };
    t.mock.method(
      globalThis,
      "fetch",
      (url: string) =>
        new Promise<Response>((resolve) =>
          url === hashedUrl
            ? setTimeout(() => resolve(hashReply()), 200)
            : setTimeout(() => resolve(Response.json({ subtitles: [plainRow] })), 3_500),
        ),
    );
    let rows: Awaited<ReturnType<typeof searchOpenSubtitlesV3>> | null = null;
    void searchOpenSubtitlesV3(hashed).then((r) => {
      rows = r;
    });
    for (let ms = 0; ms < 4_000 && rows == null; ms += 100) {
      t.mock.timers.tick(100);
      for (let i = 0; i < 20; i++) await Promise.resolve();
    }
    assert.deepEqual(
      rows?.map((r) => r.id),
      expected,
    );
  });
}

test("without the plain fallback OpenSubtitles gets only the request with the hash", async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", reply(urls));
  await searchSubtitles(hashed, {
    providers: { opensubtitles: true, addons: false, wyzie: false },
    preferredLangs: ["en"],
    plainAddonFallback: false,
  });
  assert.deepEqual(urls, [hashedUrl]);
});

test("an OpenSubtitles row reads its file name as the release and its frame rate", async (t) => {
  t.mock.method(globalThis, "fetch", reply([]));
  const [row] = await searchOpenSubtitlesV3({ imdbId: "tt0133093" });
  assert.equal(row.release, liveRow.subtitleFileName, "not the one-letter match marker");
  assert.equal(row.fps, 23.976);
});

test("an addon row that carries the same fields reads them too", async (t) => {
  t.mock.method(globalThis, "fetch", reply([]));
  const addon = {
    transportUrl: "https://os.example.test/manifest.json",
    manifest: { id: "os", name: "OS", resources: ["subtitles"], types: ["movie"] },
  } as Addon;
  const [row] = await searchAddons([addon], { imdbId: "tt0133093" }, 8_000);
  assert.equal(row.release, liveRow.subtitleFileName);
  assert.equal(row.fps, 23.976);
});

for (const empty of [hashedUrl, bareUrl]) {
  test(`an empty ${empty === hashedUrl ? "hash" : "plain"} reply waits for matches`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
    t.mock.method(globalThis, "fetch", (url: string) =>
      url === empty
        ? Promise.resolve(Response.json({ subtitles: [] }))
        : new Promise<Response>((resolve) =>
            setTimeout(() => resolve(Response.json({ subtitles: [liveRow] })), 5_000),
          ),
    );
    const result = searchOpenSubtitlesV3(hashed, true, 16_000);
    for (let ms = 0; ms < 5_100; ms += 100) {
      t.mock.timers.tick(100);
      for (let i = 0; i < 20; i++) await Promise.resolve();
    }
    assert.deepEqual(
      (await result).map((row) => row.id),
      [`os3:${liveRow.id}`],
    );
  });
}
