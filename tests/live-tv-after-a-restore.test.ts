import assert from "node:assert/strict";
import { test } from "node:test";
import "./_localstorage-stub.ts";
import { recentChannels, topChannels } from "../src/lib/iptv/channel-stats.ts";

// A backup without the logins of Live TV has no addresses among its statistics. The channels are
// there again as soon as their playlist is.

test("a channel without an address shows when its playlist has it", () => {
  const stat = (id: string, url: string, count: number) => ({
    id,
    url,
    count,
    name: id,
    logo: null,
    group: null,
    sourceId: "tv",
    lastAt: count,
  });
  const stats = [
    stat("tv::1", "", 9),
    stat("tv::2", "http://tv.example/2.ts", 5),
    stat("tv::3", "", 7),
  ];
  localStorage.setItem(
    "harbor.iptv.stats.v1",
    JSON.stringify(Object.fromEntries(stats.map((one) => [one.id, one]))),
  );
  const playlist = new Set(["tv::1"]);
  for (const list of [topChannels, recentChannels]) {
    const ids = (limit: number) => list(limit, "tv", (id) => playlist.has(id)).map(({ id }) => id);
    assert.deepEqual(ids(20), ["tv::1", "tv::2"]);
    assert.deepEqual(ids(1), ["tv::1"]);
  }
});
