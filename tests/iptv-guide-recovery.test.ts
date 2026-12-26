import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness, flushPromises } from "./helpers/hook-harness.ts";
import { loadSource } from "./helpers/load-source.ts";

test("a new guide skips the old cache and ignores late writes under the same playlist id", async () => {
  const requests = new Map<string, (value: unknown) => void>();
  const writes: unknown[] = [];
  const store = loadSource("src/lib/iptv/epg-store.ts", {
    "./xmltv": {
      fetchAndParseXmltv: (url: string) => new Promise((resolve) => requests.set(url, resolve)),
      indexProgramsByChannel: () => new Map(),
    },
    "./persistent-cache": {
      readIptvCache: async () => null,
      writeIptvCache: (_type: string, _id: string, entry: unknown) => writes.push(entry),
    },
  }) as typeof import("../src/lib/iptv/epg-store.ts");
  const load = (url: string) => store.loadEpg({ playlistId: "p", urls: [url] });
  const response = { programs: [{}], channelMeta: new Map() };
  const first = load("first");
  requests.get("first")!(response);
  await first;
  assert.equal(store.getCachedEpg("p", "second"), null);
  const second = load("second");
  const third = load("third");
  requests.get("third")!(response);
  const current = await third;
  requests.get("second")!(response);
  await second;
  assert.equal(store.getCachedEpg("p", "third"), current);
  assert.equal(writes.length, 2);
});

test("guide changes hide stale programs immediately and retry only the failed request", async () => {
  const index = { byChannel: new Map() };
  const calls: boolean[] = [];
  const hook = hookHarness("src/views/live/hooks/use-epg.ts", "useEpg", {
    "@/lib/iptv/epg-store": {
      subscribeEpg: () => () => {},
      getCachedEpg: (id: string, signature: string) =>
        id === "first" && signature === "one" ? index : null,
      loadEpg: async ({ urls, force }: { urls: string[]; force?: boolean }) => {
        calls.push(!!force);
        if (urls[0] === "two" && !force) throw Object.assign(new Error("private"), { status: 503 });
        return index;
      },
    },
    "@/lib/iptv/m3u": {},
    "@/lib/iptv/playlists-store": { usePlaylists: () => [] },
    "@/lib/iptv/xmltv": {},
    "@/lib/iptv/request-error": await import("../src/lib/iptv/request-error.ts"),
    "@/lib/i18n": { useT: () => (key: string) => key },
  });
  const first = { id: "first", epgUrl: "one" };
  const second = { id: "first", epgUrl: "two" };
  assert.equal(hook.render(first).index, index);
  await flushPromises();
  assert.equal(hook.render(second).index, null);
  await flushPromises();
  const failed = hook.render(second);
  assert.equal(failed.index, null);
  assert.ok(failed.error && !failed.error.includes("private"));
  failed.retry();
  hook.render(second);
  await flushPromises();
  assert.equal(hook.render(second).index, index);
  assert.equal(hook.render({ ...first, id: "other" }).index, null);
  assert.deepEqual(calls, [false, false, true, false]);
  hook.unmount();
});

test("an Xtream fallback is never shown under another guide scope", async () => {
  const index = { byChannel: new Map() };
  const hook = hookHarness(
    "src/views/live/hooks/use-xtream-epg-fallback.ts",
    "useXtreamEpgFallback",
    {
      "@/lib/iptv/xtream-short-epg": { hydrateShortEpg: async () => index },
      "@/lib/iptv/xtream": { credsFromServer: () => ({}) },
    },
  );
  const source = { kind: "xtream", xtream: {} };
  const channels = [{}];
  hook.render(source, channels, null, "one");
  await flushPromises();
  assert.equal(hook.render(source, channels, null, "one"), index);
  assert.equal(hook.render(source, channels, null, "two"), null);
  hook.unmount();
});
