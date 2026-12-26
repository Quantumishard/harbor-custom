import assert from "node:assert/strict";
import test from "node:test";
import { waitFor } from "./helpers/bounded-wait";
import { stremioLibrary } from "./helpers/stremio-library";

const { dismissCw } = await import("../src/lib/cw-dismiss.ts");
const { cloudLibraryPut, flushWriteQueue } = await import("../src/lib/stremio-write-queue.ts");

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const NEW_TICKS = "tt1:1:9:9:AAAA";

const show = (state: object = {}, more: object = {}) => ({
  _id: "tt1",
  type: "series",
  name: "One",
  removed: false,
  temp: false,
  _ctime: ago(900),
  _mtime: ago(2),
  state: { timeOffset: 60_000, duration: 600_000, video_id: "tt1:1:9", watched: "", ...state },
  ...more,
});
type Card = Parameters<typeof dismissCw>[0];
const card = (item: object) => item as unknown as Card;
const remove = (item: object) => dismissCw(card(item), "made-up", { acknowledged: true });

/** The card a page still shows: the show as it was before the last episodes were ticked. */
const oldCard = () => show({ watched: "tt1:1:2:2:AA" }, { _mtime: ago(50), removed: true });
/** The show in the account, with its resume point taken out and nothing else changed. */
const kept = (library: ReturnType<typeof stremioLibrary>) => {
  const { state, removed } = library.items.get("tt1")!;
  return [state.timeOffset, state.watched, removed];
};

for (const grouped of [false, true]) {
  const as = (item: object) => (grouped ? { ...item, cwMembers: [item] } : item);
  const which = grouped ? "a card of several sources" : "a card";

  test(`removing ${which} takes the resume point out of the account, and only that`, async () => {
    const library = stremioLibrary(show({ watched: NEW_TICKS }));
    assert.deepEqual(await remove(as(oldCard())), { sync: "synced" });
    assert.deepEqual(kept(library), [0, NEW_TICKS, false]);
  });

  test(`${which} that is removed without a connection takes the resume point out later`, async () => {
    const library = stremioLibrary(show());
    library.answers = false;
    assert.deepEqual(await remove(as(oldCard())), { sync: "queued" });
    library.items.set("tt1", show({ watched: NEW_TICKS }));
    library.answers = true;
    await flushWriteQueue();
    assert.deepEqual(kept(library), [0, NEW_TICKS, false]);
    await flushWriteQueue();
    assert.equal(library.writes, 1);
  });
}

test("a card that only this PC has takes nothing else out of the account", async () => {
  const here = { ...show(), local: true, name: "", _ctime: "" };
  for (const removed of [here, { ...here, cwMembers: [here, { ...here, external: "simkl" }] }]) {
    const library = stremioLibrary(show({ watched: NEW_TICKS }));
    await remove(removed);
    assert.deepEqual(kept(library), [0, NEW_TICKS, false]);
    assert.equal(library.items.get("tt1")?.name, "One");
  }
});

test("an old card does not take out the resume point of a later episode", async () => {
  for (const answers of [true, false]) {
    const library = stremioLibrary(show({ video_id: "tt1:2:1" }));
    library.answers = answers;
    await remove(oldCard());
    library.answers = true;
    await flushWriteQueue();
    assert.equal(kept(library)[0], 60_000, `with a connection: ${answers}`);
    await remove(show({ video_id: "tt1:2:1" }));
    assert.equal(kept(library)[0], 0);
  }
});

test("episodes that wait to be sent are not lost with the card", async () => {
  for (const answers of [true, false]) {
    const library = stremioLibrary(show({}, { _mtime: ago(3) }));
    library.answers = false;
    await cloudLibraryPut("made-up", card(show({ watched: NEW_TICKS }, { _mtime: ago(1) })));
    library.answers = answers;
    await remove(oldCard());
    library.answers = true;
    await flushWriteQueue();
    assert.deepEqual(kept(library), [0, NEW_TICKS, false], `with a connection: ${answers}`);
  }
});

test("a removal and episodes that are sent at that moment do not cross", async () => {
  const library = stremioLibrary(show({}, { _mtime: ago(3) }));
  library.answers = false;
  await cloudLibraryPut("made-up", card(show({ watched: NEW_TICKS }, { _mtime: ago(1) })));
  library.answers = true;
  const sending = flushWriteQueue();
  // Start the removal before the read's response can finish the write.
  await waitFor(
    () => library.asked.length > 0,
    "the queued library read",
    () => Promise.resolve(),
  );
  library.slowReads = true;
  await Promise.all([sending, remove(oldCard())]);
  assert.deepEqual(kept(library), [0, NEW_TICKS, false]);
});

test("the account is not asked for files of this PC", async () => {
  const library = stremioLibrary();
  const file = { ...show(), _id: "local:film.mkv", local: true };
  assert.deepEqual(await remove(file), { sync: "not-required" });
  assert.deepEqual(await remove({ ...file, cwMembers: [file] }), { sync: "not-required" });
  assert.deepEqual(library.asked, []);
});

test("a show that somebody went on with elsewhere keeps its new resume point", async () => {
  const library = stremioLibrary(show());
  library.answers = false;
  await remove(oldCard());
  const later = show({ timeOffset: 90_000 }, { _mtime: ago(-1) });
  library.items.set("tt1", later);
  library.answers = true;
  await flushWriteQueue();
  assert.equal(library.items.get("tt1")?.state.timeOffset, 90_000);
});

test("a show that the account does not have is not put there", async () => {
  const library = stremioLibrary();
  assert.deepEqual(await remove(oldCard()), { sync: "synced" });
  library.answers = false;
  await remove(oldCard());
  library.answers = true;
  await flushWriteQueue();
  assert.equal(library.items.size, 0);
});
