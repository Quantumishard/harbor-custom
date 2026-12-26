import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { stremioLibrary } from "./helpers/stremio-library";
import type { LibraryItem } from "../src/lib/stremio.ts";
import type { Meta } from "../src/lib/cinemeta.ts";

const { cloudLibraryPut, flushWriteQueue } = await import("../src/lib/stremio-write-queue.ts");
const { setEpisodesWatchedStremio } = await import("../src/lib/stremio-watched-sync.ts");
const { encodeWatchedEpisodes, decodeWatchedEpisodes } =
  await import("../src/lib/stremio-watched.ts");

const MINUTE = 60_000;
const start = Date.now();
const at = (minute: number) => new Date(start + minute * MINUTE).toISOString();
const videos = Array.from({ length: 12 }, (_, i) => ({
  id: `tt1:1:${i + 1}`,
  season: 1,
  episode: i + 1,
  released: `2020-01-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
})) as unknown as NonNullable<Meta["videos"]>;
const meta = { id: "tt1", type: "series", name: "One", videos } as unknown as Meta;

const field = (...episodes: number[]) =>
  encodeWatchedEpisodes(new Set(episodes.map((e) => `1:${e}`)), videos);
const show = (watched: string | null, minute: number, more: object = {}) => ({
  _id: "tt1",
  type: "series",
  name: "One",
  removed: false,
  temp: false,
  _ctime: at(-9000),
  _mtime: at(minute),
  state: { timeOffset: 1000, duration: 600_000, video_id: "tt1:1:4", watched, ...more },
});
const play = (watched: string | null, minute: number) =>
  cloudLibraryPut(
    "made-up",
    show(watched, minute, { timeOffset: 300_000 }) as unknown as LibraryItem,
  );
const tick = (...episodes: number[]) =>
  setEpisodesWatchedStremio(
    "made-up",
    meta,
    "tt1",
    videos,
    new Set(episodes.map((e) => `1:${e}`)),
    new Set(),
  );
const untick = (episode: number) =>
  setEpisodesWatchedStremio("made-up", meta, "tt1", videos, new Set(), new Set([`1:${episode}`]));

type Library = ReturnType<typeof stremioLibrary>;
/** The episodes the account shows as watched, and where the show is to go on. */
async function inAccount(library: Library) {
  const state = library.items.get("tt1")!.state;
  const seen = await decodeWatchedEpisodes(state.watched as string | null, videos);
  return [
    [...seen].map((key) => Number(key.split(":")[1])).sort((a, b) => a - b),
    state.timeOffset,
  ];
}
/** Reading works, writing does not: the service refuses for a moment. */
async function whileRefused(work: () => Promise<unknown>): Promise<void> {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (String(input).endsWith("/datastorePut")) throw new TypeError("Failed to fetch");
    return real(input, init);
  }) as typeof fetch;
  await work();
  globalThis.fetch = real;
}
async function whileOffline(library: Library, work: () => Promise<unknown>): Promise<void> {
  library.answers = false;
  await work();
  library.answers = true;
}

beforeEach(async () => {
  stremioLibrary();
  await flushWriteQueue();
  localStorage.clear();
});

test("progress that waited keeps the episodes another device ticked meanwhile", async () => {
  const library = stremioLibrary(show(await field(1, 2, 3), 0));
  await whileOffline(library, async () => play(await field(1, 2, 3), 20));
  library.items.set("tt1", show(await field(1, 2, 3, 4, 5), 10));
  await flushWriteQueue();
  assert.deepEqual(await inAccount(library), [[1, 2, 3, 4, 5], 300_000]);
});

test("progress saved again and again without a connection keeps them too", async () => {
  const library = stremioLibrary(show(await field(1), 0));
  await whileOffline(library, async () => {
    await play(await field(1), 20);
    await play(await field(1), 21);
    await play(await field(1), 22);
  });
  library.items.set("tt1", show(await field(1, 2), 10));
  await flushWriteQueue();
  assert.deepEqual(await inAccount(library), [[1, 2], 300_000]);
});

test("an episode ticked here while the service refused reaches the account later", async () => {
  const library = stremioLibrary(show(await field(1), -5));
  await whileRefused(() => tick(2));
  assert.deepEqual((await inAccount(library))[0], [1]);
  await flushWriteQueue();
  assert.deepEqual((await inAccount(library))[0], [1, 2]);
});

test("a tick taken back here while the service refused stays taken back", async () => {
  const library = stremioLibrary(show(await field(1, 2), -5));
  await whileRefused(() => untick(2));
  await flushWriteQueue();
  assert.deepEqual((await inAccount(library))[0], [1]);
});

test("a tick that waits is not lost when a card is put away before it was sent", async () => {
  const library = stremioLibrary(show(await field(1), -5));
  await whileRefused(async () => {
    await tick(2);
    await play(await field(1, 2), 20);
  });
  await flushWriteQueue();
  assert.deepEqual(await inAccount(library), [[1, 2], 300_000]);
});

test("ticked here and on another device meanwhile: the account keeps what it has", async () => {
  const library = stremioLibrary(show(await field(1), -30));
  await whileRefused(() => tick(2));
  library.items.set("tt1", show(await field(1, 5), -10));
  await flushWriteQueue();
  assert.deepEqual((await inAccount(library))[0], [1, 5]);
});

test("a title without any ticks in the account gets the ones that wait", async () => {
  const library = stremioLibrary(show(null, 0));
  await whileOffline(library, async () => play(await field(1, 2), 20));
  await flushWriteQueue();
  assert.deepEqual((await inAccount(library))[0], [1, 2]);
});
