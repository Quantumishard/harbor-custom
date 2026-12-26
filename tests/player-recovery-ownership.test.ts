import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { isLocalUrl } from "../src/lib/player/local-url.ts";
import { emptySnapshot } from "../src/lib/player/bridge.ts";
import { continuationAppliesToSource } from "../src/lib/player/continue-playback";
import { playbackSourceKey } from "../src/lib/playback-history";
import { isTruncatedEnd } from "../src/lib/player/playback-end.ts";
import { openNextSource } from "../src/views/player/next-source.ts";
import { playerLoadIdentity } from "../src/lib/player/load-identity";

function deferred<T = any>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function recoveryHarness() {
  const effects: Array<{ deps?: unknown[]; cleanup?: () => void }> = [];
  const refs: Array<{ current: any }> = [],
    states: any[] = [],
    memos: any[] = [];
  let ri = 0,
    si = 0,
    mi = 0,
    ei = 0,
    position = 0,
    timer = 0,
    actorCurrent = true;
  let pending: Array<{ i: number; deps?: unknown[]; run: () => any }> = [];
  const onClock = new Set<() => void>();
  const timeouts = new Map<number, { run: () => void; delay: number }>();
  const same = (a?: unknown[], b?: unknown[]) =>
    !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useRef: (value: any) => refs[ri++] ?? (refs[ri - 1] = { current: value }),
    useState: (value: any) => {
      const i = si++;
      if (!(i in states)) states[i] = value;
      return [
        states[i],
        (next: any) => {
          states[i] = typeof next === "function" ? next(states[i]) : next;
        },
      ];
    },
    useCallback: (fn: any, deps: unknown[]) => {
      const i = mi++;
      if (!memos[i] || !same(memos[i].deps, deps)) memos[i] = { deps, fn };
      return memos[i].fn;
    },
    useEffect: (run: () => any, deps?: unknown[]) => {
      const i = ei++;
      if (!effects[i] || !same(effects[i].deps, deps)) pending.push({ i, deps, run });
    },
  };
  const makeBridge = () => ({
    loads: [] as any[],
    destroyed: 0,
    load(src: any) {
      this.loads.push(src);
      return Promise.resolve();
    },
    destroy() {
      this.destroyed++;
    },
  });
  const bridge = makeBridge(),
    bridgeRef = { current: bridge as ReturnType<typeof makeBridge> | null };
  const proxyRequests: Array<{ args: any[]; job: ReturnType<typeof deferred> }> = [];
  const debridRequests: Array<{ args: any[]; job: ReturnType<typeof deferred> }> = [];
  const probes: Array<ReturnType<typeof deferred>> = [],
    pickers: any[][] = [],
    cleared: any[][] = [],
    marked: any[] = [];
  const dependencies = {
    getPlaybackPosition: () => position,
    getPlaybackBuffered: () => 0,
    usePlaybackFlag: (read: () => boolean) => read(),
    subscribePlaybackClock: (cb: () => void) => {
      onClock.add(cb);
      return () => onClock.delete(cb);
    },
    isLocalUrl,
    isTruncatedEnd,
    markSourceDead: (src: any) => marked.push(src),
    openNextSource,
    clearOnePickerCache: (...args: any[]) => cleared.push(args),
    isPlaybackActorCurrent: () => actorCurrent,
    continuationAppliesToSource,
    playerLoadIdentity,
    registerStreamProxy: (...args: any[]) => {
      const job = deferred();
      proxyRequests.push({ args, job });
      return job.promise;
    },
    resolveViaDebrids: (...args: any[]) => {
      const job = deferred();
      debridRequests.push({ args, job });
      return job.promise;
    },
    probeStremioServer: () => {
      const job = deferred();
      probes.push(job);
      return job.promise;
    },
    mediaKindForMetaType: (type: any) =>
      type === "movie" ? "movie" : type === "series" || type === "anime" ? "series" : undefined,
    selectionContextForMetaType: (type: any) =>
      type === "movie"
        ? { mediaKind: "movie", scope: "title", provenance: "fallback" }
        : type === "series" || type === "anime"
          ? { mediaKind: "series", scope: "episode", provenance: "fallback" }
          : undefined,
    selectionContextFor: () => ({
      mediaKind: "movie",
      scope: "title",
      provenance: "fallback",
    }),
    buildTranscodedUrl: (url: string) => `transcode:${url}`,
    BLACK_SCREEN_GRACE_MS: 15000,
    MAX_AUTORETRY_ATTEMPTS: 4,
    NEVER_STARTED_CEILING_MS: 75000,
    ROOM_STALL_MS: 15000,
    SLOW_LOAD_MS: 10000,
    STUCK_AUTORETRY_MS: 20000,
    GENUINE_FAILURE_WINDOW_MS: 30000,
  };
  const source = readFileSync(
    new URL("../src/views/player/hooks/use-auto-retry.ts", import.meta.url),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module: any = {};
  new Function("require", "exports", "window", "console", compiled)(
    (id: string) => (id === "react" ? react : dependencies),
    module,
    {
      setTimeout: (run: () => void, delay: number) => {
        timeouts.set(++timer, { run, delay });
        return timer;
      },
      clearTimeout: (id: number) => timeouts.delete(id),
      setInterval: () => ++timer,
      clearInterval() {},
    },
    { warn() {} },
  );
  let params: any = {
    src: { url: "https://media.test/a.mkv", meta: { id: "tt100", type: "movie" }, subtitles: [] },
    snap: { ...emptySnapshot, status: "loading" },
    bridgeRef,
    stremioServerTranscode: true,
    instantPlay: true,
    inRoom: false,
    debrids: [],
    selfFrameReadyRef: { current: false },
    exitPlayback() {},
    openPicker: (...args: any[]) => pickers.push(args),
    engineFailure: false,
    isP2pEngine: false,
    engineStats: null,
  };
  let result: any;
  const render = (patch: any = {}) => {
    params = { ...params, ...patch };
    ri = si = mi = ei = 0;
    pending = [];
    result = module.useAutoRetry(params);
    for (const e of pending) effects[e.i]?.cleanup?.();
    for (const e of pending) effects[e.i] = { deps: e.deps, cleanup: e.run() };
    return result;
  };
  const fail = () => render({ snap: { ...emptySnapshot, status: "error", errorCode: "decode" } });
  const cycle = () => {
    render({ snap: { ...emptySnapshot, status: "loading" } });
    fail();
  };
  render();
  return {
    render,
    fail,
    cycle,
    bridge,
    bridgeRef,
    makeBridge,
    proxyRequests,
    debridRequests,
    probes,
    pickers,
    cleared,
    marked,
    actorCurrent: (current: boolean) => {
      actorCurrent = current;
    },
    runTimeouts: (minimumDelay: number) => {
      for (const [id, timeout] of timeouts) {
        if (timeout.delay < minimumDelay) continue;
        timeouts.delete(id);
        timeout.run();
      }
    },
    runTimeout: (delay: number) => {
      for (const [id, timeout] of timeouts) {
        if (timeout.delay !== delay) continue;
        timeouts.delete(id);
        timeout.run();
      }
    },
    pendingTimeouts: () => [...timeouts.values()],
    get params() {
      return params;
    },
    clock: (pos: number) => {
      position = pos;
      for (const tell of onClock) tell();
    },
    next: (url = "https://media.test/b.mkv") =>
      render({
        src: { ...params.src, url, meta: { id: "tt200", type: "movie" } },
        snap: { ...emptySnapshot, status: "loading" },
      }),
    unmount: () => {
      for (const effect of effects) effect.cleanup?.();
    },
  };
}

function resumedSource(h: ReturnType<typeof recoveryHarness>) {
  const src = h.params.src;
  return {
    ...src,
    startPositionMs: 45000,
    continuation: {
      id: "saved-session",
      actor: { profileId: "one", storageProfileId: "one", accountId: "fixture-account" },
      positionMs: 45000,
      sourceKey: playbackSourceKey(src),
      target: { metaId: src.meta.id },
      source: { url: src.url, savedAt: 1 },
      audioTrack: { lang: "ara", title: "Arabic" },
      subtitle: { off: true },
      subDelaySec: 1.25,
      audioDelaySec: -0.2,
    },
  };
}

test("a valid resumed direct stream starts without a probe or source picker", () => {
  const h = recoveryHarness();
  h.render({ src: resumedSource(h), instantPlay: false });
  h.render({ snap: { ...emptySnapshot, status: "playing", firstFrameReady: true } });
  assert.equal(h.pickers.length, 0);
  assert.equal(h.proxyRequests.length, 0);
  assert.equal(h.probes.length, 0);
  assert.equal(h.cleared.length, 0);
});

test("failed direct continuation refreshes its picker once with the complete saved session", () => {
  const h = recoveryHarness();
  const src = resumedSource(h);
  h.render({ src, instantPlay: false });
  h.clock(45);
  h.fail();
  assert.equal(h.pickers.length, 1, "a seek position does not prove a decoded frame");
  assert.deepEqual(h.pickers[0], [
    src.meta,
    src.episode,
    {
      autoPlay: false,
      resume: true,
      continuation: src.continuation,
      queueItemId: undefined,
    },
  ]);
  assert.deepEqual(h.cleared, [[src.meta, src.episode]]);
  assert.equal(h.bridge.destroyed, 1);
  assert.equal(h.proxyRequests.length, 0);
  h.cycle();
  assert.equal(h.pickers.length, 1, "the same failed opening never repeats recovery");
});

test("a stale actor or mismatched continuation cannot reopen its picker", () => {
  for (const changed of ["actor", "target"] as const) {
    const h = recoveryHarness();
    const src = resumedSource(h);
    if (changed === "actor") h.actorCurrent(false);
    else src.continuation.target.metaId = "another-title";
    h.render({ src, instantPlay: false });
    h.fail();
    assert.equal(h.pickers.length, 0);
    assert.equal(h.bridge.loads.length, 0);
    assert.equal(h.proxyRequests.length, 0);
  }
});

test("a direct continuation that decoded a frame keeps ordinary mid-playback failure handling", () => {
  const h = recoveryHarness();
  h.render({ src: resumedSource(h), instantPlay: false });
  h.render({ snap: { ...emptySnapshot, status: "playing", firstFrameReady: true } });
  h.clock(45);
  h.fail();
  assert.equal(h.pickers.length, 0);
});

test("a terminal startup timeout recovers a direct continuation with its saved state", () => {
  const h = recoveryHarness();
  const src = resumedSource(h);
  h.render({ src, instantPlay: false });
  h.clock(45);
  h.runTimeouts(70000);
  h.render();
  assert.equal(h.pickers.length, 1);
  assert.equal(h.pickers[0][2].continuation, src.continuation);
  assert.equal(h.pickers[0][2].autoPlay, false);
});

test("a previous source's terminal error cannot dismiss a fresh direct continuation", () => {
  const h = recoveryHarness();
  h.render({ instantPlay: false });
  h.runTimeouts(70000);
  assert.ok(h.render().sourceError);
  const src = resumedSource(h);
  h.render({ src, snap: { ...emptySnapshot, status: "loading" } });
  assert.equal(h.pickers.length, 0);
  assert.equal(h.bridge.destroyed, 0);
});

test("a replaced continuation ignores the prior opening's queued startup deadline", () => {
  const h = recoveryHarness();
  const first = resumedSource(h);
  h.render({ src: first, instantPlay: false });
  const oldDeadline = h.pendingTimeouts().find((timer) => timer.delay > 70000)!;
  const next = { ...first, continuation: { ...first.continuation, id: "new-session" } };
  h.render({ src: next, snap: { ...emptySnapshot, status: "loading" } });
  oldDeadline.run();
  assert.equal(h.render().sourceError, null);
  assert.equal(h.pickers.length, 0);
});

test("a new continuation on the same URL receives its own recovery attempt", () => {
  const h = recoveryHarness();
  const first = resumedSource(h);
  h.render({ src: first, instantPlay: false });
  h.fail();
  h.bridgeRef.current = h.makeBridge();
  const next = { ...first, continuation: { ...first.continuation, id: "new-session" } };
  h.render({ src: next, snap: { ...emptySnapshot, status: "loading" } });
  h.fail();
  assert.equal(h.pickers.length, 2);
  assert.equal(h.pickers[1][2].continuation, next.continuation);
});

test("server, local, proxy, torrent, live and room sources keep their existing recovery paths", () => {
  for (const mode of ["server", "local", "proxy", "torrent", "live", "room"] as const) {
    const h = recoveryHarness();
    const src: any = resumedSource(h);
    if (mode === "server")
      src.homeServer = { connectionId: "one", itemId: "two", versionId: "three" };
    if (mode === "local") src.url = "C:/fixture/video.mkv";
    if (mode === "proxy") src.proxySessionId = "fixture-proxy";
    if (mode === "torrent") src.streamRef = { infoHash: "fixture-hash", fileIdx: 1 };
    if (mode === "live") src.meta = { ...src.meta, id: "iptv:fixture" };
    src.continuation = {
      ...src.continuation,
      target: { metaId: src.meta.id },
      sourceKey: playbackSourceKey(src),
    };
    h.render({ src, instantPlay: false, inRoom: mode === "room" });
    h.fail();
    assert.equal(h.pickers.length, 0, mode);
    assert.equal(h.cleared.length, 0, mode);
  }
});

test("an old proxy failure cannot act after a direct continuation opens its picker", async () => {
  const h = recoveryHarness();
  h.fail();
  h.cycle();
  const old = h.proxyRequests[0].job;
  const src = resumedSource(h);
  h.render({ src, instantPlay: false, snap: { ...emptySnapshot, status: "loading" } });
  h.fail();
  assert.equal(h.pickers.length, 1);
  old.reject(new Error("fixture old proxy failed"));
  await settle();
  assert.equal(h.pickers.length, 1);
  assert.equal(h.bridge.destroyed, 1);
});

async function settle() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

for (const rejected of [false, true]) {
  test(`old proxy ${rejected ? "failure" : "response"} cannot replace the user's next source`, async () => {
    const h = recoveryHarness();
    h.fail();
    h.cycle();
    assert.equal(h.proxyRequests.length, 1);
    const old = h.proxyRequests[0].job;
    h.next();
    if (rejected) old.reject(new Error("proxy unavailable"));
    else old.resolve({ url: "https://proxy.test/old" });
    await settle();
    assert.equal(h.bridge.loads.length, 1, "only the earlier same-URL retry should have loaded");
    assert.equal(h.bridge.destroyed, 0);
    assert.equal(h.pickers.length, 0, "old errors must not open the old title's picker");
  });
}

test("late proxy response cannot load a replacement bridge", async () => {
  const h = recoveryHarness();
  h.fail();
  h.cycle();
  const replacement = h.makeBridge();
  h.bridgeRef.current = replacement;
  h.proxyRequests[0].job.resolve({ url: "https://proxy.test/old" });
  await settle();
  assert.equal(replacement.loads.length, 0);
});

test("unmount cancels debrid resolution and ignores its late result", async () => {
  const h = recoveryHarness();
  h.render({ src: { ...h.params.src, streamRef: { infoHash: "fixture-hash" } }, debrids: [{}] });
  h.fail();
  const request = h.debridRequests[0];
  assert.ok(request);
  h.unmount();
  assert.equal(request.args[4].aborted, true);
  request.job.resolve({ ok: true, via: "fixture", data: { url: "https://debrid.test/old" } });
  await settle();
  assert.equal(h.bridge.loads.length, 0);
});

test("source changes during debrid header proxy setup cannot load the old stream", async () => {
  const h = recoveryHarness();
  h.render({ src: { ...h.params.src, streamRef: { infoHash: "fixture-hash" } }, debrids: [{}] });
  h.fail();
  h.debridRequests[0].job.resolve({
    ok: true,
    via: "fixture",
    data: { url: "https://debrid.test/old", headers: { "X-Fixture": "test" } },
  });
  await settle();
  assert.equal(h.proxyRequests.length, 1);
  h.next();
  h.proxyRequests[0].job.resolve({ url: "https://proxy.test/old" });
  await settle();
  assert.equal(h.bridge.loads.length, 0);
});

test("late remux response cannot replace a new source with the same URL", async () => {
  const h = recoveryHarness();
  h.fail();
  h.cycle();
  h.proxyRequests[0].job.resolve({ url: "https://proxy.test/a" });
  await settle();
  h.cycle();
  assert.equal(h.proxyRequests.length, 2);
  assert.deepEqual(h.proxyRequests[1].args[2], { transcode: true });
  h.next(h.params.src.url);
  h.proxyRequests[1].job.resolve({ url: "https://proxy.test/remux-old" });
  await settle();
  assert.equal(h.bridge.loads.length, 2);
});

test("late server probe cannot destroy a new player or select old transcoding", async () => {
  const h = recoveryHarness();
  h.render({ src: { ...h.params.src, url: "http://127.0.0.1:11470/a" } });
  h.fail();
  h.cycle();
  assert.equal(h.probes.length, 1);
  h.next();
  h.probes[0].resolve(true);
  await settle();
  assert.equal(h.bridge.destroyed, 0);
  assert.equal(h.render().transcodedUrl, null);
});

test("a same-source reload targets the stream playing now with headers only for src.url", () => {
  for (const active of ["http://127.0.0.1:5000/s/swapped", null]) {
    const h = recoveryHarness();
    const headers = { Referer: "https://media.test/" };
    h.render({ src: { ...h.params.src, headers }, activeUrlRef: { current: active } });
    h.fail();
    const load = h.bridge.loads.at(-1);
    assert.equal(load?.url, active ?? "https://media.test/a.mkv");
    assert.equal(load?.headers, active ? undefined : headers);
  }
});

test("every retry of a video that never started keeps the position it was to resume at", async () => {
  const h = recoveryHarness();
  const pendingStartRef = { current: 1200 as number | null };
  h.render({ pendingStartRef });
  h.fail();
  h.cycle();
  h.proxyRequests[0].job.resolve({ url: "https://proxy.test/current" });
  await settle();
  h.cycle();
  h.proxyRequests[1].job.resolve({ url: "https://proxy.test/remuxed" });
  await settle();
  const starts = h.bridge.loads.map((load) => load.startAtSec);
  assert.deepEqual(starts, [1200, 1200, 1200]);

  const debrid = recoveryHarness();
  const src = { ...debrid.params.src, streamRef: { infoHash: "fixture-hash" } };
  debrid.render({ src, debrids: [{}], pendingStartRef });
  debrid.fail();
  debrid.debridRequests[0].job.resolve({
    ok: true,
    via: "fixture",
    data: { url: "https://d.test" },
  });
  await settle();
  assert.equal(debrid.bridge.loads[0].startAtSec, 1200);

  const fresh = recoveryHarness();
  fresh.render({ pendingStartRef: { current: null } });
  fresh.fail();
  assert.equal(fresh.bridge.loads[0].startAtSec, undefined);
});

test("normal proxy recovery still loads the current source", async () => {
  const h = recoveryHarness();
  h.fail();
  h.cycle();
  h.proxyRequests[0].job.resolve({ url: "https://proxy.test/current" });
  await settle();
  assert.equal(h.bridge.loads.at(-1)?.url, "https://proxy.test/current");
});

test("proxy failure still advances automatic playback for the current source", async () => {
  const h = recoveryHarness();
  h.fail();
  h.cycle();
  h.proxyRequests[0].job.reject(new Error("proxy unavailable"));
  await settle();
  assert.equal(h.pickers.length, 1);
  assert.equal(h.pickers[0][0].id, "tt100");
  assert.equal(h.bridge.destroyed, 1);
});

test("playback that recovered while a proxy was pending is not interrupted", async () => {
  const h = recoveryHarness();
  h.fail();
  h.cycle();
  h.clock(30);
  h.render({ snap: { ...emptySnapshot, status: "playing", firstFrameReady: true } });
  h.proxyRequests[0].job.resolve({ url: "https://proxy.test/stale" });
  await settle();
  assert.equal(h.bridge.loads.length, 1);
});

test("normal debrid recovery retains the resolved URL and stream format", async () => {
  const h = recoveryHarness();
  h.render({ src: { ...h.params.src, streamRef: { infoHash: "fixture-hash" } }, debrids: [{}] });
  h.fail();
  h.debridRequests[0].job.resolve({
    ok: true,
    via: "fixture",
    data: { url: "https://debrid.test/current", notWebReady: true },
  });
  await settle();
  assert.deepEqual(h.bridge.loads[0], {
    url: "https://debrid.test/current",
    subtitles: [],
    notWebReady: true,
    startAtSec: undefined,
  });
});

test("a file-scoped debrid retry carries the stored file identity", () => {
  const h = recoveryHarness();
  const fileIdentity = {
    infoHash: "fixture-hash",
    provider: "rd" as const,
    providerFileId: "77",
    torrentPath: "Show/Show.S02E05.1080p.mkv",
    name: "Show.S02E05.1080p.mkv",
    sizeBytes: 4 * 1024 ** 3,
  };
  h.render({
    src: {
      ...h.params.src,
      streamRef: {
        infoHash: "fixture-hash",
        fileIdx: 2,
        resolvedFilename: "Display.Label.mkv",
        selection: {
          mediaKind: "movie" as const,
          scope: "file" as const,
          provenance: "manual" as const,
          file: {
            infoHash: "fixture-hash",
            provider: "tb" as const,
            providerFileId: "11",
            name: "Show.S02E05.720p.mkv",
            sizeBytes: 1024 ** 3,
          },
        },
        fileIdentity,
      },
    },
    debrids: [{}],
  });
  h.fail();
  const request = h.debridRequests[0];
  assert.ok(request);
  const selection = request.args[10] as any;
  assert.equal(selection.scope, "file");
  assert.equal(selection.file.provider, "rd");
  assert.equal(selection.file.providerFileId, "77");
  assert.equal(selection.file.torrentPath, "Show/Show.S02E05.1080p.mkv");
  assert.equal(selection.file.name, "Show.S02E05.1080p.mkv");
  assert.equal(selection.file.sizeBytes, 4 * 1024 ** 3);
  assert.equal(
    request.args[9],
    "Show/Show.S02E05.1080p.mkv",
    "the provider asks for the verified file's torrent path, not the display label",
  );
});

test("a verified retry identity does not inherit the declared hint's path", () => {
  const h = recoveryHarness();
  h.render({
    src: {
      ...h.params.src,
      streamRef: {
        infoHash: "fixture-hash",
        resolvedFilename: "Display.Label.mkv",
        selection: {
          mediaKind: "movie" as const,
          scope: "file" as const,
          provenance: "manual" as const,
          file: {
            infoHash: "fixture-hash",
            provider: "tb" as const,
            providerFileId: "11",
            name: "Declared.Name.mkv",
          },
        },
        fileIdentity: { infoHash: "fixture-hash", sizeBytes: 4 * 1024 ** 3 },
      },
    },
    debrids: [{}],
  });
  h.fail();
  const selection = h.debridRequests[0].args[10] as any;
  assert.ok(selection);
  assert.equal(
    selection.file.name,
    undefined,
    "the declared hint does not fill the verified identity",
  );
  assert.equal(selection.file.torrentPath, undefined);
  assert.equal(selection.file.providerFileId, undefined);
  assert.equal(h.debridRequests[0].args[9], undefined);
});

test("a retry identity for another torrent hash is discarded", () => {
  const h = recoveryHarness();
  h.render({
    src: {
      ...h.params.src,
      streamRef: {
        infoHash: "fixture-hash",
        selection: {
          mediaKind: "movie" as const,
          scope: "file" as const,
          provenance: "manual" as const,
          file: {
            infoHash: "fixture-hash",
            provider: "tb" as const,
            providerFileId: "11",
            name: "Declared.Name.mkv",
          },
        },
        fileIdentity: {
          infoHash: "other-hash",
          provider: "rd" as const,
          providerFileId: "77",
          torrentPath: "Other/File.mkv",
        },
      },
    },
    debrids: [{}],
  });
  h.fail();
  const selection = h.debridRequests[0].args[10] as any;
  assert.ok(selection);
  assert.equal(selection.file.provider, "tb");
  assert.equal(selection.file.providerFileId, "11");
  assert.equal(selection.file.name, "Declared.Name.mkv");
  assert.equal(selection.file.torrentPath, undefined);
});

test("an exact-file failover failure surfaces instead of reopening a picker", async () => {
  const h = recoveryHarness();
  h.render({
    src: {
      ...h.params.src,
      streamRef: {
        infoHash: "fixture-hash",
        selection: {
          mediaKind: "movie" as const,
          scope: "file" as const,
          provenance: "manual" as const,
          file: { infoHash: "fixture-hash", name: "Movie.Part2.mkv" },
        },
      },
    },
    debrids: [{}],
  });
  h.fail();
  h.debridRequests[0].job.resolve({ ok: false, code: "exact-file-unavailable", tried: [] });
  await settle();
  assert.equal(h.pickers.length, 0);
  assert.equal(h.render().sourceError?.exhausted, true);
});

test("an exact-file startup timeout surfaces without opening a picker", () => {
  const h = recoveryHarness();
  h.render({
    src: {
      ...h.params.src,
      streamRef: {
        infoHash: "fixture-hash",
        selection: {
          mediaKind: "movie" as const,
          scope: "file" as const,
          provenance: "manual" as const,
          file: { infoHash: "fixture-hash", name: "Movie.mkv" },
        },
      },
    },
    debrids: [],
    snap: { ...emptySnapshot, status: "loading" },
  });
  h.runTimeout(20000);
  assert.equal(h.pickers.length, 0);
  const result = h.render();
  assert.equal(result.sourceError?.host, "media.test");
  assert.equal(result.sourceError?.exhausted, true);
});

test("a link that holds no video says so in the window", async () => {
  const h = recoveryHarness();
  h.render({ instantPlay: false });
  const snap = { ...emptySnapshot, status: "error" as const, errorCode: "decode" as const };
  h.render({ snap: { ...snap, errorNoVideo: true } });
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({ snap });
  h.proxyRequests[0].job.reject(new Error("relay unavailable"));
  await settle();
  assert.equal(h.render().sourceError?.noVideo, true);
});

test("what the last source answered is not said of the next one", async () => {
  const h = recoveryHarness();
  h.render({ instantPlay: false });
  const snap = { ...emptySnapshot, status: "error" as const, errorCode: "decode" as const };
  const answered = { ...snap, errorNoVideo: true, errorHttpStatus: 404 };
  h.render({ snap: answered });
  h.render({ src: { ...h.params.src, url: "https://media.test/next.mkv" }, snap: answered });
  // The next one has all its tries: once more as it is, and then through Harbor.
  for (const _try of [1, 2]) {
    h.render({ snap: { ...emptySnapshot, status: "loading" } });
    h.render({ snap });
  }
  h.proxyRequests.at(-1)!.job.reject(new Error("relay unavailable"));
  await settle();
  const error = h.render().sourceError;
  assert.ok(error);
  assert.ok(!error.noVideo);
  assert.equal(error.status, 0);
});

test("a restored source merges its file identity into the fallback selection", () => {
  const h = recoveryHarness();
  const fileIdentity = {
    infoHash: "fixture-hash",
    provider: "tb" as const,
    providerFileId: "12",
    torrentPath: "Show/Show.S02E05.mkv",
    name: "Show.S02E05.mkv",
    sizeBytes: 1024 ** 3,
  };
  h.render({
    src: {
      ...h.params.src,
      streamRef: { infoHash: "fixture-hash", resolvedFilename: "Display.Label.mkv", fileIdentity },
    },
    debrids: [{}],
  });
  h.fail();
  const selection = h.debridRequests[0].args[10] as any;
  assert.ok(selection);
  assert.equal(selection.file.provider, "tb");
  assert.equal(selection.file.providerFileId, "12");
  assert.equal(selection.file.name, "Show.S02E05.mkv");
});

test("a rejected debrid request falls back only while its source is current", async () => {
  for (const leave of [false, true]) {
    const h = recoveryHarness();
    h.render({ src: { ...h.params.src, streamRef: { infoHash: "fixture-hash" } }, debrids: [{}] });
    h.fail();
    if (leave) h.unmount();
    h.debridRequests[0].job.reject(new Error("debrid unavailable"));
    await settle();
    assert.equal(h.pickers.length, leave ? 0 : 1);
    assert.equal(h.bridge.destroyed, leave ? 0 : 1);
  }
});

test("server transcoding activates for the current failed source and keeps its bridge", async () => {
  const h = recoveryHarness();
  h.render({ src: { ...h.params.src, url: "http://127.0.0.1:11470/a" } });
  h.fail();
  h.cycle();
  h.probes[0].resolve(true);
  await settle();
  // usePlayerBridge rebuilds only when its engine key changes, so the transcoded URL needs this bridge.
  assert.equal(h.bridge.destroyed, 0);
  assert.equal(h.bridgeRef.current, h.bridge);
  assert.equal(h.render().transcodedUrl, "transcode:http://127.0.0.1:11470/a");
});

test("a converted version gets its own chance before another source is tried", async () => {
  const t = recoveryHarness();
  t.fail();
  t.cycle();
  t.proxyRequests[0].job.resolve({ url: "https://proxy.test/a" });
  await settle();
  t.cycle();
  t.proxyRequests[1].job.resolve({ url: "https://proxy.test/remuxed" });
  await settle();
  t.cycle();
  t.probes[0].resolve(true);
  await settle();
  const { transcodedUrl } = t.fail();
  assert.equal(transcodedUrl, "transcode:https://media.test/a.mkv");
  assert.equal(t.pickers.length, 0);
  assert.equal(t.bridge.destroyed, 0);
  t.cycle();
  assert.equal(t.pickers.length, 1);
});

test("manual source recovery failure does not silently choose another title or stream", async () => {
  const h = recoveryHarness();
  h.render({ instantPlay: false });
  h.fail();
  h.cycle();
  h.proxyRequests[0].job.reject(new Error("proxy unavailable"));
  await settle();
  assert.equal(h.pickers.length, 0);
  assert.equal(h.bridge.destroyed, 0);
  assert.equal(h.render().sourceError?.host, "media.test");
});

test("a source error names the provider the viewer picked, not the play URL", async () => {
  const h = recoveryHarness();
  h.render({
    instantPlay: false,
    src: {
      ...h.params.src,
      // The player may be handed a relay URL; the viewer picked the provider URL.
      url: "https://relay.test/s/fixture",
      historyUrl: "https://nzbdav.test/content/episode.mkv",
    },
  });
  h.fail();
  h.cycle();
  h.proxyRequests[0].job.reject(new Error("relay unavailable"));
  await settle();
  assert.equal(h.render().sourceError?.host, "nzbdav.test");
});

test("showing an ordinary manual source error does not restart its recovery effect", async () => {
  const h = recoveryHarness();
  h.render({ instantPlay: false });
  h.fail();
  h.cycle();
  h.proxyRequests[0].job.reject(new Error("fixture proxy unavailable"));
  await settle();
  assert.ok(h.render().sourceError);
  assert.equal(h.proxyRequests.length, 1, "a visible error does not start another remux request");
  assert.equal(h.pickers.length, 0);
});

test("a failure after playback started is not auto-retried", () => {
  const h = recoveryHarness();
  h.render({ snap: { ...emptySnapshot, status: "playing", positionSec: 10 } });
  h.fail();
  assert.equal(h.bridge.loads.length, 0, "no same-URL reload");
  assert.equal(h.proxyRequests.length, 0, "no proxy retry");
  assert.equal(h.pickers.length, 0, "no source switch");
});

/** A film that ran to this second, as the player sees it. */
function running(patch: any = {}, at = 42) {
  const h = recoveryHarness();
  h.render(patch);
  h.render({
    snap: { ...emptySnapshot, status: "playing", firstFrameReady: true, durationSec: 900 },
  });
  h.clock(at);
  return h;
}
const brokenOff = { ...emptySnapshot, status: "error", errorCode: "decode", firstFrameReady: true };
const early = { ...emptySnapshot, status: "ended", firstFrameReady: true, durationSec: 900 };

for (const [who, patch] of [
  ["picked by Harbor", { instantPlay: true }],
  ["picked by hand", { instantPlay: false }],
  ["in a room", { inRoom: true, instantPlay: false }],
] as const)
  test(`a source ${who} that breaks off in the middle says so and knows the place`, () => {
    const h = running(patch);
    // mpv has put its clock back by the time the failure is told.
    h.clock(0);
    h.render({ snap: brokenOff });
    const { sourceError, placeMs } = h.render();
    assert.equal(sourceError?.brokeOff, true);
    assert.equal(placeMs, 42_000);
    assert.equal(h.pickers.length, 0);
    h.render({ snap: { ...brokenOff, status: "paused" } });
    assert.ok(h.render().sourceError, "a pause does not take the window away");
  });

test("a source that ends too early again goes on with the next one, from the same place", () => {
  const h = running();
  h.render({ snap: early });
  assert.equal(h.bridge.loads[0].startAtSec, 42);
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({ snap: early });
  assert.equal(h.pickers.length, 1);
  assert.equal(h.pickers[0][2].startPositionMs, 42_000);
});

test("a source that is gone when it is opened again leads on from the same place", () => {
  const h = running();
  h.render({ snap: early });
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({ snap: noLongerThere });
  assert.equal(h.pickers[0]?.[2].startPositionMs, 42_000);
});

test("picked by hand, a source that ends too early twice ends in the window", () => {
  const h = running({ instantPlay: false });
  h.render({ snap: early });
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({ snap: early });
  h.render();
  assert.equal(h.render().sourceError?.brokeOff, true);
  assert.equal(h.render().placeMs, 42_000);
});

test("the last source of a try that breaks off ends in the window, not in black", () => {
  const h = running();
  h.render({ src: { ...h.params.src, attempt: 4 } });
  h.render({ snap: early });
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({ snap: early });
  assert.equal(h.pickers.length, 0);
  h.render();
  assert.ok(h.render().sourceError);
});

test("a file of one's own that cannot be read says so, at the start and in the middle", () => {
  const src = { url: "file:///film.mkv", meta: { id: "tt100", type: "movie" }, subtitles: [] };
  const middle = running({ src });
  middle.render({ snap: early });
  assert.equal(middle.render().sourceError?.brokeOff, true);
  assert.equal(middle.bridge.loads.length, 0);
  const start = recoveryHarness();
  start.render({ src, instantPlay: false, stremioServerTranscode: false });
  start.fail();
  start.cycle();
  assert.ok(start.render().sourceError);
});

test("a download Harbor picked that cannot be opened still leads to the list", () => {
  const h = recoveryHarness();
  const src = { url: "file:///film.mkv", meta: { id: "tt100", type: "movie" }, subtitles: [] };
  h.render({ src, stremioServerTranscode: false });
  h.fail();
  h.cycle();
  assert.equal(h.pickers[0]?.[2].attempt, 1);
});

test("a place handed over is handed on when the next source does not start", () => {
  const h = recoveryHarness();
  h.render({ src: { ...h.params.src, startPositionMs: 42_000 } });
  assert.equal(h.render().placeMs, 42_000);
  h.render({ snap: noLongerThere });
  assert.equal(h.pickers[0][2].startPositionMs, 42_000);
});

test("a place that was asked for but never seen is no break in the middle", () => {
  const h = recoveryHarness();
  h.clock(45);
  h.clock(0);
  h.fail();
  assert.equal(h.bridge.loads.length, 1, "the usual tries go on");
  assert.equal(h.render().sourceError, null);
});

test("the old file's clock is not the place of the episode that follows it", () => {
  const h = running();
  // It goes on while the new one's start place is looked up.
  h.render({ src: { ...h.params.src, url: "https://media.test/b.mkv" } });
  h.clock(43);
  h.render({ snap: { ...h.params.snap, status: "paused" } });
  h.clock(0);
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({ snap: noLongerThere });
  assert.equal(h.pickers.length, 1, "the usual way on, no window about a break");
  assert.equal(h.pickers[0][2].startPositionMs, undefined);
});

test("the episode that follows in the same player has a place of its own", () => {
  const h = running();
  h.render({ src: { ...h.params.src, url: "https://media.test/b.mkv" } });
  const film = h.params.snap;
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({ snap: film });
  h.clock(20);
  h.render({ snap: brokenOff });
  assert.equal(h.render().sourceError?.brokeOff, true);
  assert.equal(h.render().placeMs, 20_000);
});

test("a stream that breaks off and never comes back when opened again is given up", () => {
  const h = running({ instantPlay: false });
  h.runTimeouts(70000);
  h.render({ snap: early });
  h.clock(0);
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  assert.equal(h.render().sourceError, null);
  h.runTimeouts(70000);
  assert.ok(h.render().sourceError);
  assert.equal(h.render().placeMs, 42_000);
});

test("a stream that comes back after a break may go on", () => {
  const h = running({ instantPlay: false });
  h.render({ snap: early });
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({
    snap: { ...emptySnapshot, status: "playing", firstFrameReady: true, durationSec: 900 },
  });
  h.runTimeouts(70000);
  assert.equal(h.render().sourceError, null);
});

test("opened again and over at once, without a length, is a second break", () => {
  const h = running({ instantPlay: false });
  h.render({ snap: early });
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({ snap: { ...emptySnapshot, status: "ended" } });
  assert.equal(h.render().sourceError?.brokeOff, true);
});

test("a source is marked when it is refused in the middle or breaks off twice, not at a first break", () => {
  const marked = (...snaps: any[]) => {
    const h = running({ instantPlay: false });
    for (const snap of snaps) h.render({ snap });
    return h.marked.length;
  };
  assert.equal(marked(brokenOff), 0);
  assert.equal(marked(noLongerThere), 1);
  assert.equal(marked(early, { ...emptySnapshot, status: "loading" }, early), 1);
});

test("the place belongs to one opening", () => {
  const h = running();
  h.next();
  assert.equal(h.render().placeMs, undefined);
});

test("slow first frames before playback starts are not reported as a dead source", () => {
  const h = recoveryHarness();
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    const playing = {
      ...emptySnapshot,
      status: "playing",
      firstFrameReady: false,
      videoWidth: 0,
      videoHeight: 0,
    };
    h.render({ instantPlay: false, snap: playing });
    now += 20_000;
    // Re-run the black-screen watch without changing what the player is doing.
    h.render({ src: { ...h.params.src, subtitles: [] }, snap: { ...playing } });
    assert.equal(h.render().sourceError, null);
  } finally {
    Date.now = realNow;
  }
});

test("a source error raised during playback clears when the stream is running", () => {
  const h = recoveryHarness();
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    h.clock(30);
    const playing = {
      ...emptySnapshot,
      status: "playing",
      firstFrameReady: true,
      videoWidth: 0,
      videoHeight: 0,
    };
    h.render({ instantPlay: false, snap: playing });
    now += 20_000;
    h.render({ src: { ...h.params.src, subtitles: [] }, snap: { ...playing } });
    assert.equal(h.render().sourceError?.status, 0);
    assert.equal(h.marked.length, 0, "a slow start is no proof against a source somebody chose");
    assert.equal(h.render().sourceError, null);
  } finally {
    Date.now = realNow;
  }
});

const noLongerThere = {
  ...emptySnapshot,
  status: "error",
  errorCode: "decode",
  errorHttpStatus: 404,
};

test("a link the provider no longer has is not tried in other ways first", () => {
  for (const instantPlay of [false, true]) {
    const h = recoveryHarness();
    h.render({ instantPlay });
    h.render({ snap: noLongerThere });
    assert.equal(h.bridge.loads.length, 0, "no same-URL reload");
    assert.equal(h.proxyRequests.length, 0, "no proxy retry");
    assert.equal(h.pickers.length, instantPlay ? 1 : 0);
    if (!instantPlay) assert.equal(h.render().sourceError?.status, 404);
  }
});

test("a refusal that is told before the start is still known when time runs out", () => {
  const h = recoveryHarness();
  h.render({ instantPlay: false });
  h.render({ snap: { ...emptySnapshot, status: "loading", errorHttpStatus: 403 } });
  h.runTimeouts(70000);
  assert.equal(h.render().sourceError?.status, 403);
});

test("another debrid is still asked for a file that one no longer has", () => {
  const h = recoveryHarness();
  h.render({ src: { ...h.params.src, streamRef: { infoHash: "fixture-hash" } }, debrids: [{}] });
  h.render({ snap: noLongerThere });
  assert.equal(h.debridRequests.length, 1);
  assert.equal(h.pickers.length, 0);
});

test("the window tells the provider's own answer, not that of Harbor's later tries", async () => {
  const h = recoveryHarness();
  h.render({ instantPlay: false });
  h.render({ snap: { ...noLongerThere, errorHttpStatus: 403 } });
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.render({ snap: { ...noLongerThere, errorHttpStatus: 502 } });
  h.proxyRequests[0].job.reject(new Error("fixture proxy unavailable"));
  await settle();
  assert.equal(h.render().sourceError?.status, 403);
});

test("an answer Harbor got around is not told when a later stream fails", () => {
  const h = recoveryHarness();
  h.render({ instantPlay: false });
  h.render({ snap: { ...noLongerThere, errorHttpStatus: 403 } });
  h.render({ snap: { ...emptySnapshot, status: "playing", firstFrameReady: true } });
  h.render({ snap: noLongerThere });
  assert.equal(h.render().sourceError?.status, 404);
});

test("only the source this player was opened with is marked, not a stream switched to by hand", () => {
  for (const [playing, marked] of [
    ["https://media.test/a.mkv", 1],
    ["https://other.test/b.mkv", 0],
  ] as const) {
    const h = recoveryHarness();
    h.render({ activeUrlRef: { current: playing } });
    h.render({ snap: noLongerThere });
    assert.equal(h.pickers.length, 1);
    assert.equal(h.marked.length, marked);
  }
});

test("a later source does not get the answer of the one before", async () => {
  const h = recoveryHarness();
  h.render({ instantPlay: false });
  h.render({ snap: noLongerThere });
  h.next();
  h.fail();
  h.cycle();
  h.proxyRequests[0].job.reject(new Error("fixture proxy unavailable"));
  await settle();
  assert.equal(h.render().sourceError?.status, 0);
});

test("an in-place switch makes debrid failover use the switched source", () => {
  const h = recoveryHarness();
  const original = {
    ...h.params.src,
    url: "https://media.test/original.mkv",
    historyUrl: "https://original.test/file.mkv",
    streamRef: { infoHash: "original-hash", fileIdx: 1, resolvedFilename: "Original.mkv" },
  };
  const switched = {
    ...h.params.src,
    url: "https://relay.test/switched",
    historyUrl: "https://switched.test/file.mkv",
    streamRef: {
      infoHash: "switched-hash",
      fileIdx: 4,
      resolvedFilename: "Show.S02E05.Switched.mkv",
      cachedSlugs: ["tb"],
    },
  };
  h.render({ src: original, activeSrcRef: { current: switched }, debrids: [{}] });
  h.fail();
  const request = h.debridRequests[0];
  assert.ok(request);
  assert.equal(request.args[0], "switched-hash");
  assert.equal(request.args[1], 4);
  assert.deepEqual(request.args[2], { tb: true });
  assert.equal(request.args[9], "Show.S02E05.Switched.mkv");
});

test("a startup timeout names the switched source host, not the original", () => {
  const h = recoveryHarness();
  const original = {
    ...h.params.src,
    url: "https://media.test/original.mkv",
    historyUrl: "https://original.test/file.mkv",
  };
  const switched = {
    ...h.params.src,
    url: "https://relay.test/switched",
    historyUrl: "https://switched.test/file.mkv",
  };
  h.render({
    src: original,
    activeSrcRef: { current: switched },
    instantPlay: false,
    snap: { ...emptySnapshot, status: "loading" },
  });
  h.runTimeouts(70000);
  assert.equal(h.render().sourceError?.host, "switched.test");
});

test("an in-place switch to an exact-file source keeps its no-substitute rule", () => {
  const h = recoveryHarness();
  const original = {
    ...h.params.src,
    url: "https://media.test/original.mkv",
    streamRef: { infoHash: "original-hash", fileIdx: 1 },
  };
  const switched = {
    ...h.params.src,
    url: "https://relay.test/switched",
    streamRef: {
      infoHash: "switched-hash",
      selection: {
        mediaKind: "movie" as const,
        scope: "file" as const,
        provenance: "manual" as const,
        file: { infoHash: "switched-hash", name: "Movie.mkv" },
      },
    },
  };
  h.render({
    src: original,
    activeSrcRef: { current: switched },
    instantPlay: true,
    snap: { ...emptySnapshot, status: "loading" },
  });
  h.runTimeout(20000);
  assert.equal(h.pickers.length, 0);
  assert.equal(h.render().sourceError?.exhausted, true);
});

test("a pending recovery cannot write over a source a switch took over", async () => {
  const h = recoveryHarness();
  const loadStateRef = { current: { token: 0, switching: false, committed: false } };
  const original = { ...h.params.src, streamRef: { infoHash: "original-hash" } };
  h.render({ src: original, debrids: [{}], loadStateRef });
  h.fail();
  const request = h.debridRequests[0];
  assert.ok(request);
  // The switch owns the bridge from here on: token moved, source replaced.
  loadStateRef.current.token += 1;
  loadStateRef.current.switching = true;
  const switched = {
    ...h.params.src,
    url: "https://relay.test/switched",
    streamRef: { infoHash: "switched-hash" },
  };
  h.render({
    src: original,
    activeSrcRef: { current: switched },
    loadStateRef,
    snap: { ...emptySnapshot, status: "loading" },
  });
  request.job.resolve({
    ok: true,
    via: "fixture",
    data: { url: "https://debrid.test/stale", notWebReady: true },
  });
  await settle();
  assert.equal(h.bridge.loads.length, 0, "the stale load never lands");
});

test("an error from the load a switch is replacing is ignored", () => {
  const h = recoveryHarness();
  const loadStateRef = { current: { token: 1, switching: true, committed: false } };
  h.render({ loadStateRef });
  h.fail();
  assert.equal(h.pickers.length, 0);
  assert.equal(h.debridRequests.length, 0);
  assert.equal(h.proxyRequests.length, 0);
});

test("a decode retry for a switched source loads its own transcode", async () => {
  const h = recoveryHarness();
  const original = { ...h.params.src, url: "http://127.0.0.1:11470/a" };
  const switched = { ...h.params.src, url: "http://127.0.0.1:11470/b" };
  const loadStateRef = { current: { token: 1, switching: false, committed: true } };
  const rescued: string[] = [];
  h.render({
    src: original,
    activeSrcRef: { current: switched },
    loadStateRef,
    onSwitchedTranscode: (url: string) => rescued.push(url),
  });
  h.fail();
  h.cycle();
  assert.equal(h.probes.length, 1);
  h.clock(42);
  h.probes[0].resolve(true);
  await settle();
  assert.equal(h.render().transcodedUrl, null, "the original source owns no transcode here");
  const load = h.bridge.loads.at(-1);
  assert.equal(load.url, "transcode:http://127.0.0.1:11470/b");
  assert.deepEqual(load.subtitles, []);
  assert.equal(load.notWebReady, true);
  assert.equal(load.startAtSec, 42, "the rescue resumes where playback was");
  assert.deepEqual(rescued, ["transcode:http://127.0.0.1:11470/b"]);
});

test("a same-url switch keeps its own subtitles through a decode rescue", async () => {
  const h = recoveryHarness();
  const url = "http://127.0.0.1:11470/same";
  const original = { ...h.params.src, url };
  const subtitles = [{ url: "https://subs.test/switched.vtt", lang: "en" }];
  const switched = {
    ...h.params.src,
    url,
    streamRef: { infoHash: "switched-hash" },
    subtitles,
  };
  const loadStateRef = { current: { token: 1, switching: false, committed: true } };
  h.render({ src: original, activeSrcRef: { current: switched }, loadStateRef });
  h.fail();
  h.cycle();
  assert.equal(h.probes.length, 1, "committed ownership, not the URL, identifies the switch");
  h.probes[0].resolve(true);
  await settle();
  const load = h.bridge.loads.at(-1);
  assert.equal(load.url, `transcode:${url}`);
  assert.deepEqual(load.subtitles, subtitles);
  assert.equal(load.notWebReady, true);
});

test("a failed switch leaves a decode rescue on the original path", async () => {
  const h = recoveryHarness();
  const url = "http://127.0.0.1:11470/a";
  const original = { ...h.params.src, url };
  const loadStateRef = { current: { token: 1, switching: false, committed: false } };
  h.render({ src: original, loadStateRef });
  h.fail();
  h.cycle();
  assert.equal(h.probes.length, 1);
  h.probes[0].resolve(true);
  await settle();
  assert.equal(h.render().transcodedUrl, `transcode:${url}`);
  assert.equal(
    h.bridge.loads.some((load: { url: string }) => load.url.startsWith("transcode:")),
    false,
    "nothing committed, so the transcode stays on the original loader",
  );
});

test("a switched transcode rescue is not applied twice to its own output", async () => {
  const h = recoveryHarness();
  const base = "http://127.0.0.1:11470/b";
  const original = { ...h.params.src, url: "http://127.0.0.1:11470/a" };
  const switched = { ...h.params.src, url: base };
  const activeSrcRef = { current: switched };
  const loadStateRef = { current: { token: 1, switching: false, committed: true } };
  const onSwitchedTranscode = (url: string) => {
    activeSrcRef.current = { ...switched, url };
  };
  const render = () =>
    h.render({
      src: original,
      activeSrcRef,
      loadStateRef,
      activeBaseUrl: base,
      onSwitchedTranscode,
    });
  render();
  h.fail();
  h.cycle();
  assert.equal(h.probes.length, 1);
  h.probes[0].resolve(true);
  await settle();
  assert.equal(h.probes.length, 1);
  assert.equal(
    h.bridge.loads.filter((load: { url: string }) => load.url.startsWith("transcode:")).length,
    1,
  );
  // Fail the rescued stream itself: it must not be transcoded again.
  render();
  h.render({ snap: { ...emptySnapshot, status: "loading" } });
  h.fail();
  await settle();
  assert.equal(h.probes.length, 1, "no second transcode probe for the same load");
  assert.equal(
    h.bridge.loads.filter((load: { url: string }) => load.url.startsWith("transcode:")).length,
    1,
    "the rescue output is not transcoded recursively",
  );
});

test("an already-transcoded original source is not transcoded again", async () => {
  const h = recoveryHarness();
  const url = "http://127.0.0.1:11470/hlsv2/id/master.m3u8";
  h.render({ src: { ...h.params.src, url } });
  h.fail();
  h.cycle();
  await settle();
  assert.equal(h.probes.length, 0);
  assert.equal(
    h.bridge.loads.some((load: { url: string }) => load.url.startsWith("transcode:")),
    false,
  );
});

test("a remote switch from a local file enables proxy recovery", () => {
  const h = recoveryHarness();
  const remote = h.params.src;
  h.render({ src: { ...remote, url: "file:///movie.mkv" }, activeSrcRef: { current: remote } });
  h.fail();
  h.cycle();
  assert.equal(h.proxyRequests[0]?.args[0], remote.url);
});

test("a same-URL replacement reloads with only its own headers", () => {
  const h = recoveryHarness();
  const headers = { Referer: "https://new.test/" };
  h.render({
    src: { ...h.params.src, headers: { Referer: "https://old.test/" } },
    activeSrcRef: { current: { ...h.params.src, headers } },
    activeUrlRef: { current: h.params.src.url },
  });
  h.fail();
  assert.deepEqual(h.bridge.loads[0]?.headers, headers);
});
