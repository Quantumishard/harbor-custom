import assert from "node:assert/strict";
import test from "node:test";
import { pickCompletedTorrentDownload } from "../src/lib/download/completed-torrent-match.ts";

const HASH = "a49ed900a438611a0eaf55f082d8eedc992db524";

type Item = {
  id: string;
  status: string;
  startedAt: number;
  season: number | null;
  episode: number | null;
  infoHash: string;
  fileIdx: number;
};

function item(id: string, fileIdx: number, season: number | null, episode: number | null): Item {
  return { id, status: "done", startedAt: fileIdx, season, episode, infoHash: HASH, fileIdx };
}

const refOf = (i: Item) => ({ infoHash: i.infoHash, fileIdx: i.fileIdx });
const pick = (items: Item[], fileIdx?: number, hint?: { season: number; episode: number }) =>
  pickCompletedTorrentDownload(items, refOf, HASH.toUpperCase(), fileIdx, hint)?.id ?? null;

test("a downloaded episode with the addon's file index does not stand in for another episode", () => {
  // The addon sends fileIdx 0 for every episode of the pack; only E01 is on disk.
  assert.equal(pick([item("e1", 0, 2, 1)], 0, { season: 2, episode: 3 }), null);
});

test("the requested episode wins over a different episode sharing the addon's file index", () => {
  const items = [item("e1", 0, 2, 1), item("e3", 2, 2, 3)];
  assert.equal(pick(items, 0, { season: 2, episode: 3 }), "e3");
});

test("a download with no recorded episode still matches by file index", () => {
  assert.equal(pick([item("x", 0, null, null)], 0, { season: 2, episode: 3 }), "x");
});

test("without an episode hint the file index decides", () => {
  const items = [item("e1", 0, 2, 1), item("e3", 2, 2, 3)];
  assert.equal(pick(items, 2), "e3");
  assert.equal(pick(items, 5), null);
});

test("without a file index or hint only a single download of the torrent is used", () => {
  assert.equal(pick([item("e1", 0, 2, 1)]), "e1");
  assert.equal(pick([item("e1", 0, 2, 1), item("e3", 2, 2, 3)]), null);
});

test("unfinished downloads and other torrents are ignored", () => {
  const unfinished = { ...item("e3", 2, 2, 3), status: "downloading" };
  const other = { ...item("o3", 2, 2, 3), infoHash: "ffff" };
  assert.equal(pick([unfinished, other], undefined, { season: 2, episode: 3 }), null);
});
