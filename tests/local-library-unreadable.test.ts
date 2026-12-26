import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { LocalEntry } from "../src/lib/local-library.ts";
import {
  freshStorage,
  idb,
  local,
  settle,
  startAgain,
  storage,
} from "./helpers/troubled-storage.ts";

// The library of local files lives in IndexedDB. When that does not answer at a start, the library
// is unknown, not empty, and nothing may be written over it.

const KEY = "harbor.library.local.v1";
type Library = typeof import("../src/lib/local-library.ts");

const entry = (name: string, more: Partial<LocalEntry> = {}): LocalEntry => ({
  id: name,
  path: `D:\\Films\\${name}.mkv`,
  filename: `${name}.mkv`,
  title: name,
  type: "movie",
  year: null,
  folder: "D:\\Films",
  addedAt: 1,
  ...more,
});

/** Harbor started again: fresh modules, the same storage. */
async function start(): Promise<Library> {
  const library = await startAgain<Library>("local-library.ts", /local-library/);
  await library.localLibraryReady().catch(() => {});
  await settle();
  return library;
}
const names = (list: LocalEntry[]) => list.map((e) => e.title).sort();
const afterRestart = async () => names((await start()).readLocalLibrary());

beforeEach(() => {
  freshStorage();
  idb.set("entries", [entry("mine"), entry("second", { title: "Chosen", needsReview: false })]);
});

for (const kind of ["read", "open"] as const) {
  test(`files added while the library cannot be read join the others (${kind})`, async () => {
    storage.trouble = kind;
    const library = await start();
    library.addLocalEntries([entry("new")]);
    await settle();
    assert.deepEqual(names(library.readLocalLibrary()), ["new"]);
    storage.trouble = "none";
    assert.deepEqual(await afterRestart(), ["Chosen", "mine", "new"]);
    assert.equal(local.get(KEY), undefined, "what was put aside has moved over");
  });

  test(`a storage that answers again gives the library back without a restart (${kind})`, async () => {
    storage.trouble = kind;
    const library = await start();
    library.addLocalEntries([entry("new")]);
    await settle();
    storage.trouble = "none";
    let told = 0;
    library.subscribeLocalLibrary(() => told++);
    await settle();
    assert.deepEqual(names(library.readLocalLibrary()), ["Chosen", "mine", "new"]);
    assert.ok(told > 0, "the open page hears of it");
    assert.deepEqual(await afterRestart(), ["Chosen", "mine", "new"]);
  });

  test(`a match or a removal in such a run counts afterwards (${kind})`, async () => {
    storage.trouble = kind;
    const library = await start();
    library.addLocalEntries([entry("mine"), entry("second")]);
    library.updateLocalEntry("mine", { title: "Matched", needsReview: false });
    library.removeLocalEntry("second");
    await settle();
    storage.trouble = "none";
    assert.deepEqual(await afterRestart(), ["Matched"]);
  });

  test(`a library that cannot be read is neither backed up nor cut down (${kind})`, async () => {
    storage.trouble = kind;
    const library = await start();
    library.addLocalEntries([entry("new")]);
    await settle();
    await assert.rejects(library.localLibraryReady());
    await assert.rejects(library.removeLocalEntriesAcknowledged([entry("new")]));
    assert.equal((idb.get("entries") as LocalEntry[]).length, 2);
  });
}

test("a new scan in such a run does not replace a title chosen by hand", async () => {
  storage.trouble = "read";
  (await start()).addLocalEntries([entry("second", { id: "scanned again" })]);
  await settle();
  storage.trouble = "none";
  assert.deepEqual(await afterRestart(), ["Chosen", "mine"]);
});

test("a title chosen by hand in such a run replaces the one chosen before", async () => {
  storage.trouble = "read";
  const library = await start();
  library.addLocalEntries([entry("second")]);
  library.updateLocalEntry("second", { title: "Chosen again", needsReview: false });
  await settle();
  storage.trouble = "none";
  assert.deepEqual(await afterRestart(), ["Chosen again", "mine"]);
});

test("a write that is refused at its end is not lost with the next start", async () => {
  const library = await start();
  storage.trouble = "commit";
  library.addLocalEntries([entry("new")]);
  await settle();
  storage.trouble = "none";
  assert.deepEqual(await afterRestart(), ["Chosen", "mine", "new"]);
});

test("a library that is read as usual is not written again", async () => {
  await start();
  await settle();
  assert.equal(storage.puts, 0);
});

test("a storage that stays away is asked once, not with every card", async () => {
  storage.trouble = "read";
  const library = await start();
  const asked = storage.gets;
  for (let i = 0; i < 50; i += 1) library.readLocalLibrary();
  await settle();
  assert.equal(storage.gets, asked);
});
