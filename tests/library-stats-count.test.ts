import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { collectWatchEvents } from "../src/lib/wrapped/collect.ts";
import { savePlayback } from "../src/lib/playback-history.ts";

test("Stats tells a film from a series in what was played here", async () => {
  const stream = { url: "https://example.invalid/a.mkv" };
  savePlayback("tt0111161", { ...stream, title: "A film" } as never);
  savePlayback("tt0903747", { ...stream, title: "A series" } as never, 1, 2);
  savePlayback("kitsu:7442", { ...stream, title: "An anime" } as never, 1, 1);
  const { events } = await collectWatchEvents({ traktConnected: false });
  assert.deepEqual(Object.fromEntries(events.map((event) => [event.id, event.type])), {
    tt0111161: "movie",
    tt0903747: "series",
    "kitsu:7442": "anime",
  });
});
