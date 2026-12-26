import assert from "node:assert/strict";
import test from "node:test";
import { emptySnapshot } from "../src/lib/player/bridge.ts";
import { isLocalUrl } from "../src/lib/player/local-url.ts";
import { hookHarness, flushPromises } from "./helpers/hook-harness.ts";
import { playbackFileHints } from "../src/lib/subtitles/file-hints.ts";

function switcherHarness(started = false) {
  const resolved: any[] = [];
  const saved: any[][] = [];
  const resumeReads: any[][] = [];
  const loads: any[] = [];
  const bridge = {
    load: async (args: any) => {
      loads.push(args);
    },
    play: async () => {},
  };
  const debrids: any[] = [];
  const harness = hookHarness(
    "src/views/player/hooks/use-stream-switcher.ts",
    "useStreamSwitcher",
    {
      "@/lib/player/playback-clock": {
        getPlaybackPosition: () => 0,
        usePlaybackFlag: () => started,
      },
      "@/lib/player/live-src": { isLivePlaybackSrc: () => false },
      "@/lib/player/local-url": { isLocalUrl },
      "@/lib/picker-cache": { pinPickerCache() {}, unpinPickerCache() {} },
      "@/lib/resume": {
        readResumeMs: (...args: any[]) => {
          resumeReads.push(args);
          return 0;
        },
      },
      "@/lib/dead-streams": { SHORT_PLAYBACK_SEC: 180 },
      "@/lib/playback-history": {
        savePlayback: (...args: any[]) => saved.push(args),
      },
      "@/lib/streams/resolve": {
        resolveStream: async (...args: any[]) => {
          resolved.push(args[5]);
          return { ok: true, via: "debrid", data: { url: "https://cdn.test/next.mkv" } };
        },
      },
      "@/lib/stream-proxy": {
        registerStreamProxy: async () => ({ url: "", sessionId: "" }),
        unregisterStreamProxy: async () => {},
      },
      "@/lib/player/startup-profile": { playbackStartupProfile: () => undefined },
      "@/lib/streams/playback-redirect": {
        resolvePlaybackRedirect: async ({ url }: { url: string }) => url,
      },
      "@/lib/subtitles/file-hints": { playbackFileHints },
    },
    { window: { setTimeout: () => 0, clearTimeout() {} } },
  );
  const params = (season: number, episode: number) => ({
    bridgeRef: { current: bridge },
    src: {
      url: `https://media.test/s${season}e${episode}.mkv`,
      meta: { id: "tt100", type: "series", name: "Show" },
      episode: { season, episode },
      subtitles: [],
    },
    snap: { ...emptySnapshot, status: "playing" },
    debrids,
  });
  return { harness, params, resolved, saved, resumeReads, loads };
}

test("direct playback preserves the session's first stream check for a catalog title", () => {
  const { harness, params } = switcherHarness(true);
  for (const id of ["local:clip", "url:clip", "iptv:channel", "tt100", "tt101", "tt102"]) {
    const input = params(1, 1);
    input.src.meta.id = id;
    input.src.url = id === "tt100" ? "file:///clip.mkv" : `https://media.test/${id}.mp4`;
    harness.render(input);
    assert.equal(harness.render(input).streamCheckOpen, id === "tt101", id);
  }
});

test("a switched stream carries the addon's file hash and size for subtitle addons", async () => {
  const h = switcherHarness();
  const api = h.harness.render(h.params(1, 1));
  await api.onSwitchStream({
    addonId: "addon",
    url: "https://cdn.test/next.mkv",
    title: "Show S01E01",
    behaviorHints: { videoHash: "8e245d9679d31e12", videoSize: 652_174_912 },
  });
  const after = h.harness.render(h.params(1, 1));
  assert.equal(after.liveStreamRef?.videoHash, "8e245d9679d31e12");
  assert.equal(after.liveStreamRef?.videoSize, 652_174_912);
});

test("a stream switch after an in-place episode change resolves and saves the current episode", async () => {
  const h = switcherHarness();
  h.harness.render(h.params(1, 1));
  const api = h.harness.render(h.params(1, 2));
  await api.onSwitchStream({ addonId: "addon", infoHash: "abc", title: "Show S01E02" });
  assert.equal(h.loads.length, 1);
  assert.deepEqual(h.resolved.at(-1), { season: 1, episode: 2 });
  assert.deepEqual(h.resumeReads.at(-1)?.slice(1), [1, 2]);
  assert.deepEqual(h.saved.at(-1)?.slice(2), [1, 2]);
});

function deferred() {
  let resolve!: (value?: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function overlappingHarness(failHash?: string, deferHash?: string, rejectHash?: string) {
  const loads: Array<{ args: any; job: ReturnType<typeof deferred> }> = [];
  const resolveJobs: Array<{ hash: string; job: ReturnType<typeof deferred> }> = [];
  const saved: any[][] = [];
  const bridge = {
    load: (args: any) => {
      const job = deferred();
      loads.push({ args, job });
      return job.promise;
    },
    play: async () => {},
  };
  const harness = hookHarness(
    "src/views/player/hooks/use-stream-switcher.ts",
    "useStreamSwitcher",
    {
      "@/lib/player/playback-clock": {
        getPlaybackPosition: () => 0,
        usePlaybackFlag: () => false,
      },
      "@/lib/player/local-url": { isLocalUrl },
      "@/lib/subtitles/file-hints": { playbackFileHints },
      "@/lib/player/live-src": { isLivePlaybackSrc: () => false },
      "@/lib/picker-cache": { pinPickerCache() {}, unpinPickerCache() {} },
      "@/lib/resume": { readResumeMs: () => 0 },
      "@/lib/dead-streams": { SHORT_PLAYBACK_SEC: 180 },
      "@/lib/playback-history": {
        savePlayback: (...args: any[]) => saved.push(args),
      },
      "@/lib/streams/resolve": {
        resolveStream: async (stream: any) => {
          if (stream.infoHash === rejectHash) throw new Error("resolve failed");
          if (stream.infoHash === failHash) return { ok: false, code: "not-cached", tried: [] };
          if (stream.infoHash === deferHash) {
            const job = deferred();
            resolveJobs.push({ hash: stream.infoHash, job });
            return job.promise;
          }
          return {
            ok: true,
            via: "debrid",
            data: { url: `https://cdn.test/${stream.infoHash}.mkv` },
          };
        },
      },
      "@/lib/stream-proxy": {
        registerStreamProxy: async () => ({ url: "", sessionId: "" }),
        unregisterStreamProxy: async () => {},
      },
      "@/lib/player/startup-profile": { playbackStartupProfile: () => undefined },
      "@/lib/streams/playback-redirect": {
        resolvePlaybackRedirect: async ({ url }: { url: string }) => url,
      },
    },
    { window: { setTimeout: () => 0, clearTimeout() {} } },
  );
  const loadStateRef = { current: { token: 0, switching: false, committed: false } };
  const params = {
    bridgeRef: { current: bridge },
    src: {
      url: "https://media.test/show.mkv",
      meta: { id: "tt100", type: "series", name: "Show" },
      episode: { season: 1, episode: 1 },
      subtitles: [],
    },
    snap: { ...emptySnapshot, status: "playing" },
    debrids: [],
    loadStateRef,
  };
  return { harness, params, loads, resolveJobs, saved, loadStateRef };
}

test("a newer switch wins and its load is the last one issued", async () => {
  const h = overlappingHarness();
  h.harness.render(h.params);
  const api = h.harness.render(h.params);
  const first = api.onSwitchStream({ addonId: "addon", infoHash: "aaa", title: "A" });
  await flushPromises();
  assert.equal(h.loads.length, 1);
  const second = api.onSwitchStream({ addonId: "addon", infoHash: "bbb", title: "B" });
  await flushPromises();
  assert.equal(h.loads.length, 1, "the newer load waits for the one in flight");
  h.loads[0].job.resolve();
  await first;
  await flushPromises();
  assert.equal(h.loads.length, 2, "the newer switch loads after the superseded one");
  h.loads[1].job.resolve();
  await second;
  assert.equal(h.saved.length, 1, "only the newer switch publishes");
  assert.equal(h.saved[0][1].url, "https://cdn.test/bbb.mkv");
  assert.equal(
    h.loads.at(-1)?.args.url,
    "https://cdn.test/bbb.mkv",
    "the bridge's final load is the newer source",
  );
  assert.equal(h.loadStateRef.current.switching, false);
});

test("a failed newer switch lets the source already loading commit", async () => {
  const h = overlappingHarness("bbb");
  h.harness.render(h.params);
  const api = h.harness.render(h.params);
  const first = api.onSwitchStream({ addonId: "addon", infoHash: "aaa", title: "A" });
  await flushPromises();
  assert.equal(h.loads.length, 1);
  assert.equal(h.loadStateRef.current.switching, true);
  const second = api.onSwitchStream({ addonId: "addon", infoHash: "bbb", title: "B" });
  await second;
  assert.equal(h.loads.length, 1, "the newer switch failed before taking ownership");
  h.loads[0].job.resolve();
  await first;
  assert.equal(h.saved.length, 1, "the source already loading still commits");
  assert.equal(h.saved[0][1].url, "https://cdn.test/aaa.mkv");
  assert.equal(h.loadStateRef.current.switching, false);
  assert.equal(h.loadStateRef.current.committed, true);
});

test("a committed switch resets when the item or episode changes", async () => {
  const h = overlappingHarness();
  h.harness.render(h.params);
  const api = h.harness.render(h.params);
  const switched = api.onSwitchStream({ addonId: "addon", infoHash: "aaa", title: "A" });
  await flushPromises();
  h.loads[0].job.resolve();
  await switched;
  assert.equal(h.loadStateRef.current.committed, true);
  h.harness.render({
    ...h.params,
    src: {
      ...h.params.src,
      url: "https://media.test/s1e2.mkv",
      episode: { season: 1, episode: 2 },
    },
  });
  assert.equal(h.loadStateRef.current.committed, false);
  assert.equal(h.loadStateRef.current.switching, false);
});

test("a source that commits while a newer request resolves keeps the newer UI", async () => {
  const h = overlappingHarness(undefined, "bbb");
  h.harness.render(h.params);
  let api = h.harness.render(h.params);
  api.setSwitcherOpen(true);
  api = h.harness.render(h.params);
  const first = api.onSwitchStream({ addonId: "addon", infoHash: "aaa", title: "A" });
  await flushPromises();
  assert.equal(h.loads.length, 1);
  const second = api.onSwitchStream({ addonId: "addon", infoHash: "bbb", title: "B" });
  await flushPromises();
  assert.equal(h.resolveJobs.length, 1);
  h.loads[0].job.resolve();
  await first;
  api = h.harness.render(h.params);
  assert.equal(api.swapResolvingKey, "bbb", "the newer request keeps its resolving key");
  assert.equal(api.switcherOpen, true, "the newer request keeps the switcher open");
  h.resolveJobs[0].job.resolve({
    ok: true,
    via: "debrid",
    data: { url: "https://cdn.test/bbb.mkv" },
  });
  await flushPromises();
  assert.equal(h.loads.length, 2, "the newer request is now loading");
  h.loads[1].job.resolve();
  await second;
  await flushPromises();
  api = h.harness.render(h.params);
  assert.equal(api.swapResolvingKey, null);
  assert.equal(api.switcherOpen, false);
  assert.equal(h.saved.at(-1)?.[1]?.url, "https://cdn.test/bbb.mkv");
});

test("an unmounted pending switch cannot load or save", async () => {
  const h = overlappingHarness(undefined, "bbb");
  h.harness.render(h.params);
  const api = h.harness.render(h.params);
  const pending = api.onSwitchStream({ addonId: "addon", infoHash: "bbb", title: "B" });
  await flushPromises();
  assert.equal(h.resolveJobs.length, 1);
  h.harness.unmount();
  h.resolveJobs[0].job.resolve({
    ok: true,
    via: "debrid",
    data: { url: "https://cdn.test/bbb.mkv" },
  });
  await pending;
  assert.equal(h.loads.length, 0);
  assert.equal(h.saved.length, 0);
});

test("a rejected resolution clears its own resolving key", async () => {
  const h = overlappingHarness(undefined, undefined, "bbb");
  h.harness.render(h.params);
  let api = h.harness.render(h.params);
  api.setSwitcherOpen(true);
  api = h.harness.render(h.params);
  await api.onSwitchStream({ addonId: "addon", infoHash: "bbb", title: "B" });
  api = h.harness.render(h.params);
  assert.equal(api.swapResolvingKey, null, "the failed request clears its spinner");
  assert.equal(api.switcherOpen, true, "the picker stays open for another choice");
  assert.equal(h.loads.length, 0);
  assert.equal(h.saved.length, 0);
});

test("changing only episode coordinates cancels a pending switch", async () => {
  const h = overlappingHarness(undefined, "aaa");
  const api = h.harness.render(h.params);
  const pending = api.onSwitchStream({ addonId: "addon", infoHash: "aaa" });
  await flushPromises();
  h.harness.render({
    ...h.params,
    src: { ...h.params.src, episode: { season: 1, episode: 2 } },
  });
  h.resolveJobs[0].job.resolve({
    ok: true,
    via: "debrid",
    data: { url: "https://cdn.test/old.mkv" },
  });
  await flushPromises();
  assert.equal(h.loads.length, 0);
  await pending;
  assert.equal(h.saved.length, 0);
});
