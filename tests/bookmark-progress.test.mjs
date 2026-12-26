import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const load = (path, mocks = {}, storage, more = "") => {
  const source = read(path).replaceAll("import.meta.env", "({DEV:false})") + more;
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", "localStorage", code)(
    (id) => mocks[id] ?? {},
    exports,
    storage,
  );
  return exports;
};

test("temporary browsing entries never enter Watchlist with bookmark filtering disabled", () => {
  const tab = load("src/views/library/watchlist-tab.tsx");
  const items = [
    { _id: "saved", removed: false, temp: false },
    { _id: "browsed", removed: false, temp: true },
  ];
  assert.deepEqual(
    tab.filterLibrary(items, false, "watchlist").map((x) => x._id),
    ["saved"],
  );
  assert.deepEqual(
    tab.filterLibrary(items, false, "library").map((x) => x._id),
    ["saved", "browsed"],
  );
});

for (const remote of [
  null,
  { removed: true, temp: false, _mtime: "2026-01-01" },
  { removed: false, temp: true, _mtime: "2026-01-01" },
  { removed: false, temp: false, _mtime: "2026-01-01" },
]) {
  test(`offline progress respects latest bookmark membership ${JSON.stringify(remote)}`, async () => {
    const writes = [];
    const data = new Map();
    let offline = true;
    const queue = load(
      "src/lib/stremio-write-queue.ts",
      {
        "@/lib/stremio": {
          libraryGetOneStrict: async () => remote,
          libraryPut: async (auth, item) => {
            if (offline) throw Error("offline");
            writes.push(item);
          },
        },
        "./active-profile-id": {
          isNuvioProviderActive: () => false,
        },
        "./stremio-item-lock": { withItemLock: (_id, fn) => fn() },
        "./stremio-session": { stremioSignIns: () => [] },
      },
      { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) },
    );
    await queue.cloudLibraryPut("fixture", {
      _id: "tt1",
      removed: false,
      temp: false,
      _mtime: "2026-01-02",
      state: { timeOffset: 60000 },
    });
    offline = false;
    await queue.flushWriteQueue();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].removed, remote?.removed ?? true);
    assert.equal(writes[0].temp, !remote || remote.removed || remote.temp);
    assert.equal(writes[0].state.timeOffset, 60000);
  });
}

/** The player's writer before an account that holds `membership`. */
function player(
  membership,
  threshold = { isAnimePlayback: () => false, watchedThresholdForId: () => 85 },
) {
  const account = { offline: false, writes: [] };
  const lock = { withItemLock: async (_id, fn) => fn() };
  const queue = load(
    "src/lib/stremio-write-queue.ts",
    {
      "@/lib/stremio": {
        libraryGetOneStrict: async () => {
          if (account.offline) throw Error("offline");
          return membership;
        },
        libraryPut: async (_auth, item) => void account.writes.push(item),
      },
      "./active-profile-id": { isNuvioProviderActive: () => false },
      "./stremio-item-lock": lock,
      "./stremio-play-record": load("src/lib/stremio-play-record.ts"),
      "./stremio-session": { stremioSignIns: () => [] },
    },
    { getItem: () => null, setItem: () => {} },
  );
  const { writeLibraryItem } = load(
    "src/views/player/hooks/use-stremio-sync.ts",
    {
      "@/lib/stremio-item-lock": lock,
      "@/lib/stremio-unsent-marks": { noteUnsent: () => {} },
      "@/lib/stremio-write-queue": queue,
      "@/lib/watched-threshold": threshold,
    },
    undefined,
    "\nexport { writeLibraryItem };",
  );
  return { account, writeLibraryItem, flushWriteQueue: queue.flushWriteQueue };
}

for (const membership of [
  null,
  { _id: "tt1", state: {}, removed: true, temp: false },
  { _id: "tt1", state: {}, removed: false, temp: true },
  { _id: "tt1", state: {}, removed: false, temp: false },
]) {
  test(`active progress respects fresh bookmark membership ${JSON.stringify(membership)}`, async () => {
    const { account, writeLibraryItem } = player(membership);
    await writeLibraryItem(
      "fixture",
      { meta: { id: "tt1", name: "Fixture", type: "movie" } },
      { durationSec: 3600, status: "playing" },
      "tt1",
      300,
      false,
    );
    assert.equal(account.writes.length, 1);
    const [written] = account.writes;
    assert.equal(written.removed, !membership || membership.removed || membership.temp);
    assert.equal(written.temp, !membership || membership.removed || membership.temp);
    assert.equal(written.state.timeOffset, 300000);
  });
}

test("an unreachable membership read leaves the write in the queue, which replays it", async () => {
  const membership = { _id: "tt1", removed: false, temp: false, state: {} };
  const { account, writeLibraryItem, flushWriteQueue } = player(membership);
  account.offline = true;
  const written = await writeLibraryItem(
    "fixture",
    { meta: { id: "tt1", name: "Fixture", type: "movie" } },
    { durationSec: 3600, status: "playing" },
    "tt1",
    300,
    false,
  );
  assert.equal(written, null);
  account.offline = false;
  await flushWriteQueue();
  // Dropping the write here would lose the progress outright, since the queue is the only thing
  // that replays it once the server answers again.
  assert.equal(account.writes.length, 1);
  assert.equal(account.writes[0].removed, false);
  assert.equal(account.writes[0].temp, false);
  assert.equal(account.writes[0].state.timeOffset, 300000);
});

test("automatic Stremio watched marking uses the configured anime or other threshold", async () => {
  for (const scenario of [
    { type: "series", isAnime: true, threshold: 70, expectedAnime: true },
    { type: "movie", threshold: 80, expectedAnime: false },
  ]) {
    const { account, writeLibraryItem } = player(null, {
      isAnimePlayback: (src) => src.meta.type === "anime" || src.isAnime === true,
      watchedThresholdForId: (_id, isAnime) => {
        assert.equal(isAnime, scenario.expectedAnime);
        return scenario.threshold;
      },
    });
    await writeLibraryItem(
      "fixture",
      { meta: { id: "tt1", name: "Fixture", type: scenario.type }, isAnime: scenario.isAnime },
      { durationSec: 200, status: "playing" },
      "tt1",
      (scenario.threshold / 100) * 200,
      false,
    );
    assert.equal(account.writes.length, 1);
    assert.equal(account.writes[0].state.flaggedWatched, 1);
  }
});

const film = { meta: { id: "tt1", name: "Fixture", type: "movie" } };
const episodes = [
  { season: 1, episode: 1 },
  { season: 1, episode: 2 },
];
const lastEpisode = {
  meta: { id: "tt1", name: "Fixture", type: "series", videos: episodes },
  episode: { season: 1, episode: 2, imdbSeason: 1, imdbEpisode: 2 },
};
const withoutNumber = {
  meta: lastEpisode.meta,
  episode: { season: 1, episode: 2, videoId: "kitsu:1:2" },
};
const hour = { durationSec: 3600, status: "playing" };

for (const [what, src, snap, position, isTerminal, expected] of [
  ["a film at 88 percent is not over for the account", film, hour, 3168, true, [0, 0, 3_168_000]],
  ["at 90 percent it is", film, hour, 3240, true, [1, 1, 3_240_000]],
  [
    "an episode that breaks off near its end was not watched and keeps its place",
    lastEpisode,
    { ...hour, status: "error" },
    3500,
    true,
    [0, 0, 3_500_000],
  ],
  ["the last episode leaves no place to go on from", lastEpisode, hour, 3500, true, [1, 1, 0]],
  ["until it is closed its place stays", lastEpisode, hour, 3500, false, [1, 1, 3_500_000]],
  ["a short clip is not the film", film, { ...hour, durationSec: 149 }, 140, true, null],
  ["an episode without a number there is not written", withoutNumber, hour, 3500, true, null],
]) {
  test(`what the account hears of a play: ${what}`, async () => {
    const { account, writeLibraryItem } = player(null, {
      isAnimePlayback: () => false,
      watchedThresholdForId: (_id, _isAnime, percent) => percent,
    });
    await writeLibraryItem("fixture", src, snap, "tt1", position, isTerminal);
    const state = account.writes[0]?.state;
    assert.deepEqual(
      state ? [state.timesWatched, state.flaggedWatched, state.timeOffset] : null,
      expected,
    );
  });
}

test("what plays right now is sent, also when the clock of another device is ahead", async () => {
  const membership = { _id: "tt1", removed: false, state: {}, _mtime: "2999-01-01T00:00:00.000Z" };
  const { account, writeLibraryItem } = player(membership);
  assert.ok(await writeLibraryItem("fixture", film, hour, "tt1", 300, false));
  assert.equal(account.writes[0].state.timeOffset, 300_000);
});
