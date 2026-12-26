import "./_localstorage-stub.ts";
import "./_indexeddb-stub.ts";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";

const library = await import("@/lib/local-library");
const scan = await import("@/views/library/local-tab/scan");
type LocalEntry = import("@/lib/local-library").LocalEntry;

type Answer = "ok" | "down" | "no details";
let tmdb: Answer = "ok";
const found = { id: 100, title: "Dune", release_date: "1984-12-14", poster_path: "/1984.jpg" };
const details = {
  imdb_id: "tt0087182",
  vote_average: 6.3,
  runtime: 137,
  genres: [{ name: "Science Fiction" }],
};
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = decodeURIComponent(String(input instanceof Request ? input.url : input));
  if (tmdb === "down") return new Response("", { status: 503 });
  if (url.includes("/search/")) return Response.json({ results: [found] });
  return tmdb === "no details" ? new Response("", { status: 503 }) : Response.json(details);
}) as typeof fetch;

const PATH = "D:\\Films\\Dune.mkv";
const FOLDER = "D:\\Films";

function view(files = [{ path: PATH, filename: "Dune.mkv", size: 9_000 }]) {
  const hook = hookHarness("src/views/library/local-tab/use-local-scan.ts", "useLocalScan", {
    "@/lib/fs-scope": { allowFsPaths: async () => {}, localLibraryPaths: () => [] },
    "@/lib/local-library": library,
    "@/lib/local-library/sidecars": { clearSidecarCache() {}, countNfoFor: async () => 0 },
    "@/lib/local-library/removals": {
      localPathKey: (path: string) => path.toLowerCase(),
      removedLocalPaths: () => new Set(),
    },
    "@/lib/settings": {
      useSettings: () => ({ settings: { tmdbKey: "key", localMinFileSizeMb: 0 }, update() {} }),
    },
    "@/lib/i18n": { useT: () => (key: string) => key },
    "./scan": scan,
    "@tauri-apps/api/core": { invoke: async () => files },
    "@tauri-apps/plugin-dialog": { open: async () => FOLDER },
  });
  const args = { items: library.readLocalLibrary(), setToast() {} };
  const idle = async () => {
    for (let turn = 0; turn < 500; turn++) {
      await flushPromises();
      await new Promise<void>((done) => setImmediate(done));
      if (!hook.render(args).busy) return;
    }
    assert.fail("the scan never ended");
  };
  return {
    async rescan(mode: "tmdb" | "nfo" = "tmdb") {
      await hook.render(args).rescanFolder(FOLDER);
      hook.render(args).onPickMode(mode);
      await idle();
    },
    async addFolder() {
      await hook.render(args).onAddFolder();
      hook.render(args).onPickMode("tmdb");
      await idle();
    },
  };
}

const only = (): LocalEntry => {
  const entries = library.readLocalLibrary();
  assert.equal(entries.length, 1);
  return entries[0];
};
const matchByHand = () =>
  library.updateLocalEntries([only().id], {
    tmdbId: 438631,
    imdbId: "tt1160419",
    poster: "https://image.tmdb.org/t/p/w185/2021.jpg",
    title: "Dune: Part One",
    year: 2021,
    type: "movie",
    needsReview: false,
  });
const match = ({ tmdbId, imdbId, title, year, poster }: LocalEntry) => ({
  tmdbId,
  imdbId,
  title,
  year,
  poster,
});

beforeEach(async () => {
  tmdb = "ok";
  await library.localLibraryReady();
  library.clearLocalLibrary();
});

for (const mode of ["tmdb", "nfo"] as const) {
  test(`a rescan (${mode}) keeps what somebody matched by hand`, async () => {
    await view().rescan();
    assert.equal(only().tmdbId, 100);
    matchByHand();
    const before = match(only());
    await view().rescan(mode);
    assert.deepEqual(match(only()), before);
    // A second one too: the mark that it was done by hand has to stay.
    await view().rescan(mode);
    assert.deepEqual(match(only()), before);
  });

  test(`a rescan (${mode}) while TMDB is away keeps the matches there are`, async () => {
    await view().rescan();
    const before = only();
    tmdb = "down";
    await view().rescan(mode);
    const after = only();
    assert.deepEqual(match(after), match(before));
    assert.equal(after.rating, 6.3);
    assert.equal(after.runtime, 137);
    assert.deepEqual(after.genres, ["Science Fiction"]);
  });
}

test("adding the same folder again keeps what somebody matched by hand", async () => {
  await view().rescan();
  matchByHand();
  const before = match(only());
  await view().addFolder();
  assert.deepEqual(match(only()), before);
});

test("a title found again without its details keeps the details it had", async () => {
  await view().rescan();
  tmdb = "no details";
  await view().rescan();
  assert.equal(only().imdbId, "tt0087182");
  assert.equal(only().runtime, 137);
  assert.deepEqual(only().genres, ["Science Fiction"]);
});

test("a match the machine made may still become a better one", async () => {
  await view().rescan();
  library.updateLocalEntries([only().id], { tmdbId: 7, imdbId: "tt0000007", title: "Dunes" });
  await view().rescan();
  assert.equal(only().tmdbId, 100);
  assert.equal(only().imdbId, "tt0087182");
  assert.equal(only().title, "Dune");
});

test("what a rescan learns about the file itself is taken, also under a match by hand", async () => {
  await view().rescan();
  matchByHand();
  await view([
    { path: PATH, filename: "Dune.mkv", size: 12_000, subtitlePaths: ["D:\\Films\\Dune.srt"] },
  ] as never).rescan();
  assert.equal(only().tmdbId, 438631);
  assert.equal(only().size, 12_000);
  assert.deepEqual(only().subtitlePaths, ["D:\\Films\\Dune.srt"]);
});

test("a new file in the folder is still added", async () => {
  await view().rescan();
  matchByHand();
  await view([
    { path: PATH, filename: "Dune.mkv", size: 9_000 },
    { path: "D:\\Films\\Dune 1984.mkv", filename: "Dune 1984.mkv", size: 5_000 },
  ]).rescan();
  const ids = library.readLocalLibrary().map((entry) => entry.tmdbId);
  assert.deepEqual(ids.sort(), [100, 438631]);
});
