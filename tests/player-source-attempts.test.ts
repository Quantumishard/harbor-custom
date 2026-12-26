import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import * as deadStreams from "../src/lib/dead-streams.ts";
import * as loadIdentity from "../src/lib/player/load-identity.ts";
import * as playbackEnd from "../src/lib/player/playback-end.ts";
import * as stallWait from "../src/lib/player/stall-wait.ts";
import * as autoPosition from "../src/views/play-picker/auto-position.ts";
import * as nextSource from "../src/views/player/next-source.ts";
import { emptySnapshot, type PlayerSnapshot } from "../src/lib/player/bridge.ts";
import { hookHarness } from "./helpers/hook-harness.ts";

/** What mpv tells of its own empty window before any file is open. */
const EMPTY_WINDOW = { videoWidth: 960, videoHeight: 540 };
const PLAYER_UTILS = {
  BLACK_SCREEN_GRACE_MS: 1,
  MAX_AUTORETRY_ATTEMPTS: 5,
  NEVER_STARTED_CEILING_MS: 1,
  ROOM_STALL_MS: 1,
  SLOW_LOAD_MS: 1,
  STUCK_AUTORETRY_MS: 1,
};

type Source = { url?: string; infoHash?: string; addonId: string; title: string };
type End = "plays" | "list has nothing left" | "player stays on it" | "still trying";

const direct = (n: number): Source => ({
  url: `https://example.test/${n}.mp4`,
  addonId: "a",
  title: `Source ${n}`,
});
const torrent = (n: number): Source => ({ infoHash: `hash${n}`, addonId: "a", title: `T${n}` });
const many = (make: (n: number) => Source, count: number) =>
  Array.from({ length: count }, (_, i) => make(i + 1));

/** The player with one source; next holds the attempt of every list it opened again. */
function openPlayer(options: {
  source?: Source;
  attempt?: number | null;
  inRoom?: boolean;
  isLive?: boolean;
  stall?: boolean;
  autoFired?: boolean;
}) {
  let stalled: (() => void) | undefined;
  const hook = hookHarness(
    "src/views/player/hooks/use-next-source.ts",
    "useNextSource",
    {
      "@/lib/player/playback-clock": { getPlaybackPosition: () => 0 },
      "@/lib/player/stall-wait": stallWait,
      "../next-source": nextSource,
      "../player-utils": PLAYER_UTILS,
    },
    {
      window: {
        setTimeout: (fn: () => void) => ((stalled = fn), 1),
        clearTimeout: () => (stalled = undefined),
      },
    },
  );
  const recovery = hookHarness(
    "src/views/player/hooks/use-auto-retry.ts",
    "useAutoRetry",
    {
      "@/lib/player/playback-clock": {
        getPlaybackPosition: () => 0,
        getPlaybackBuffered: () => 0,
        subscribePlaybackClock: () => () => {},
        usePlaybackFlag: (read: () => boolean) => read(),
      },
      "@/lib/player/playback-end": playbackEnd,
      "@/lib/player/local-url": { isLocalUrl: () => false },
      "@/lib/picker-cache": { clearOnePickerCache() {} },
      "@/lib/streams/resolve": {},
      "@/lib/stream-proxy": {},
      "@/lib/stremio-server": {},
      "@/lib/playback-history": {},
      "@/lib/player/continue-playback": {},
      "@/lib/player/load-identity": loadIdentity,
      "@/lib/torrent/engine-stats": { GENUINE_FAILURE_WINDOW_MS: 1 },
      "../next-source": nextSource,
      "../player-utils": PLAYER_UTILS,
    },
    {
      window: { setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {} },
      console: { warn() {} },
    },
  );
  const bridgeRef = { current: { load: async () => {}, destroy() {} } };
  const next: number[] = [];
  const { url = "https://debrid.test/1", ...streamRef } = options.source ?? direct(1);
  const src = {
    // Some sources play through Harbor's own address; the list only knows theirs.
    url: "http://127.0.0.1:1/play",
    historyUrl: url,
    meta: { id: options.isLive ? "iptv:1" : "tt1", type: "movie" },
    attempt: options.attempt,
    autoFired: options.autoFired ?? true,
    isLive: options.isLive ?? false,
    streamRef,
  };
  const snapRef = { current: { ...emptySnapshot, status: "loading", ...EMPTY_WINDOW } };
  const show = (change: Partial<PlayerSnapshot> = {}) => {
    snapRef.current = { ...snapRef.current, ...change };
    const both = {
      src,
      snap: snapRef.current,
      inRoom: options.inRoom ?? false,
      exitPlayback() {},
      openPicker(_meta: unknown, _episode: unknown, o: { attempt: number }) {
        next.push(o.attempt);
        // The list takes the player's place.
        hook.unmount();
        recovery.unmount();
      },
    };
    recovery.render({
      ...both,
      bridgeRef,
      stremioServerTranscode: false,
      instantPlay: src.autoFired,
      debrids: [],
      selfFrameReadyRef: { current: false },
      engineFailure: false,
      isP2pEngine: false,
      engineStats: null,
    });
    if (next.length === 0)
      hook.render({
        ...both,
        snapRef,
        nextOnStall: options.stall ?? false,
        stallWaitSec: 10,
      });
  };
  show();
  return {
    next,
    show,
    /** mpv gives the link up; Harbor loads it once more, and mpv gives it up again. */
    fail(answer: Partial<PlayerSnapshot> = {}) {
      for (let i = 0; i < 2 && next.length === 0; i++) {
        show({ status: "loading", errorCode: null });
        show({ status: "error", errorCode: "decode", ...answer });
      }
    },
    wait: () => stalled?.(),
  };
}

/** What the list offers autoplay, in the order it was found. */
function offered(sources: Source[], lastResort: boolean): Source[] {
  const list = hookHarness("src/views/play-picker/use-auto-candidates.ts", "useAutoCandidates", {
    "@/lib/dead-streams": deadStreams,
    "@/lib/torrent/stremio-stream": { engineP2pEligible: () => true },
    "@/lib/playback-history": {},
    "@/lib/together/source-match": {},
    "@/lib/together/host-stream": {},
    "./picker-utils": {
      hasInstantMarker: () => true,
      isWatchHub: () => false,
      needsDownload: () => false,
    },
    "@/lib/streams/trust": {},
    "@/lib/episode-span": {},
  });
  return list.render({
    filteredPicker: { all: sources, allRaw: sources, primary: null },
    isCached: () => true,
    preferredLangs: [],
    filterDisabled: true,
    lastResort,
  });
}

/** One title from the click on Play until it plays or Harbor gives up; the picker and the player take turns as in the app. */
function run(
  sources: Source[],
  options: {
    works?: number;
    inRoom?: boolean;
    isLive?: boolean;
    how?: "error" | "stall";
    unresolved?: number[];
    startAttempt?: number;
    remembered?: boolean;
    listDone?: (attempt: number) => boolean;
  } = {},
): { tried: number[]; end: End } {
  const { works, inRoom = false, isLive = false, how = "error", unresolved = [] } = options;
  const tried: number[] = [];
  let attempt: number | null = options.startAttempt ?? 0;
  for (let round = 0; round < 30; round++) {
    // The picker opens, with the sources that are not marked dead.
    const listDone = options.listDone?.(attempt ?? 0) ?? true;
    const listed = offered(sources, listDone && !attempt);
    if (listed.length === 0 && listDone) return { tried, end: "list has nothing left" };
    const picker = hookHarness(
      "src/views/play-picker/use-auto-fire.ts",
      "useAutoFire",
      {
        "@/lib/torrent/stremio-stream": { engineP2pEligible: () => false },
        "./picker-utils": {
          hasInstantMarker: () => true,
          streamMatchesLangs: () => true,
          torrentFilename: () => "",
        },
        "@/lib/streams/episode-file": { episodeVariantMatch: () => true },
        "@/lib/episode-span": { episodeSpanContains: () => true },
        "@/lib/playback-history": { preferredSourceAddonPending: () => false },
        "@/lib/together/provider": {
          useTogether: () => ({ snapshot: { state: inRoom ? "joined" : "idle" } }),
        },
        "./auto-position": autoPosition,
      },
      { window: { setTimeout: () => 1, clearTimeout() {} } },
    );
    let picked: Source | null | undefined;
    const autoFiredRef = { current: false };
    let autoAttemptIdx = 0;
    const show = () => {
      picked = undefined;
      picker.render({
        autoActive: true,
        rememberedHandledFirst: options.remembered === true && attempt === 0,
        preferredSourceMatched: options.remembered === true,
        attempt,
        autoCandidates: listed,
        resolving: null,
        autoAttemptIdx,
        autoSettleReady: true,
        pipelineDone: listDone,
        firstResultAt: 0,
        isCached: () => true,
        p2pAutoConsent: false,
        preferredLangs: [],
        hasStrongAddon: false,
        isTorrentioStream: () => false,
        addonQuorum: { settled: 1, total: 1, queriedAddonIds: [], settledAddonIds: [] },
        pipelineStartedAt: 0,
        autoFiredRef,
        setAutoSettleReady() {},
        setAutoCancelled() {},
        onPlay: (s: Source | null) => (picked = s),
      });
    };
    show();
    // The picker itself opens the source that played last time.
    if (options.remembered && attempt === 0) picked = listed[0];
    // A source whose link cannot be made never reaches the player; the picker takes the next one itself.
    while (picked && unresolved.includes(sources.indexOf(picked) + 1)) {
      if (++autoAttemptIdx >= listed.length) return { tried, end: "list has nothing left" };
      autoFiredRef.current = false;
      show();
    }
    if (picked === null) return { tried, end: "list has nothing left" };
    if (picked === undefined) return { tried, end: "still trying" };
    const n = sources.indexOf(picked) + 1;
    tried.push(n);
    if (n === works) return { tried, end: "plays" };

    const player = openPlayer({ source: picked, attempt, inRoom, isLive, stall: how === "stall" });
    if (how === "stall") player.wait();
    else player.fail();
    const next = player.next[0];
    if (next == null) return { tried, end: "player stays on it" };
    attempt = next;
  }
  return { tried, end: "still trying" };
}

test.beforeEach(() => deadStreams.clearDeadStreams());

for (const [kind, make] of [
  ["direct links", direct],
  ["torrents", torrent],
] as const) {
  test(`${kind}: with every source dead each is tried once, then it ends`, () => {
    assert.deepEqual(run(many(make, 3)), { tried: [1, 2, 3], end: "list has nothing left" });
  });

  test(`${kind}: the fifth of six is reached`, () => {
    assert.deepEqual(run(many(make, 6), { works: 5 }), { tried: [1, 2, 3, 4, 5], end: "plays" });
  });

  test(`${kind}: one dead source is tried once`, () => {
    assert.deepEqual(run(many(make, 1)), { tried: [1], end: "list has nothing left" });
  });

  test(`${kind}: a long list of dead sources stops at the limit`, () => {
    const { tried, end } = run(many(make, 20));
    assert.deepEqual(tried, [1, 2, 3, 4, 5, 6]);
    assert.equal(end, "player stays on it");
  });

  test(`${kind}: after a dead remembered source the others follow in order`, () => {
    assert.deepEqual(run(many(make, 3), { remembered: true }).tried, [1, 2, 3]);
  });

  test(`${kind}: a stalled source goes on in the same way`, () => {
    const how = "stall";
    assert.deepEqual(run(many(make, 3), { how }).tried, [1, 2, 3]);
    deadStreams.clearDeadStreams();
    assert.deepEqual(run(many(make, 20), { how }).tried, [1, 2, 3, 4, 5, 6]);
    deadStreams.clearDeadStreams();
    assert.equal(run(many(make, 6), { works: 5, how }).end, "plays");
  });

  test(`${kind}: one that failed is not picked by itself the next time`, () => {
    run(many(make, 2), { works: 2 });
    assert.deepEqual(run(many(make, 2), { works: 2 }).tried, [2]);
  });
}

test("direct links and torrents in one list are each tried once", () => {
  const mixed = [direct(1), torrent(2), torrent(3), direct(4), direct(5)];
  assert.deepEqual(run(mixed).tried, [1, 2, 3, 4, 5]);
});

test("a source whose link could not be made does not send autoplay back", () => {
  assert.deepEqual(run(many(direct, 5), { unresolved: [1, 2] }).tried, [3, 4, 5]);
});

test("a list that is still filling is waited for, not started over", () => {
  const listDone = (attempt: number) => attempt === 0;
  assert.deepEqual(run(many(direct, 1), { listDone }), { tried: [1], end: "still trying" });
});

test("a failed download still leads to the one source in the list", () => {
  // The picker opens with attempt 0 and plays the file on the disk; that pick is never told.
  run([direct(8), direct(9)], { works: 1 });
  autoPosition.autoStart(0);
  assert.deepEqual(run(many(direct, 1), { startAttempt: 1, works: 1 }).end, "plays");
});

test("with every source marked dead a new click still tries each of them once", () => {
  run(many(direct, 3));
  assert.deepEqual(run(many(direct, 3)), { tried: [1, 2, 3], end: "list has nothing left" });
  assert.deepEqual(run(many(direct, 3), { works: 2 }), { tried: [1, 2], end: "plays" });
});

test("while the list fills, marked sources wait for the ones still to come", () => {
  run(many(direct, 2));
  assert.deepEqual(run(many(direct, 2), { listDone: () => false }).tried, []);
});

test("only a provider that refuses keeps a source away for hours", (t) => {
  const MIN = 60_000;
  const away = (failure: Partial<PlayerSnapshot>, minutes: number) => {
    deadStreams.clearDeadStreams();
    openPlayer({ source: direct(1) }).fail(failure);
    t.mock.timers.tick(minutes * MIN);
    return deadStreams.isStreamDead(direct(1));
  };
  t.mock.timers.enable({ apis: ["Date"] });
  for (const refusal of [403, 404, 410]) {
    assert.equal(away({ errorHttpStatus: refusal }, 60), true, `${refusal}`);
    assert.equal(away({ errorHttpStatus: refusal }, 5 * 60), false, `${refusal}, much later`);
  }
  // No answer at all, too busy, or broken for now.
  for (const passing of [undefined, 408, 429, 503]) {
    assert.equal(away({ errorHttpStatus: passing }, 5), true, `${passing}`);
    assert.equal(away({ errorHttpStatus: passing }, 15), false, `${passing}, a little later`);
  }
});

test("without a network nothing is said about the source", (t) => {
  Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
  t.after(() => delete (navigator as { onLine?: boolean }).onLine);
  openPlayer({ source: direct(1) }).fail();
  assert.equal(deadStreams.isStreamDead(direct(1)), false);
});

test("on live TV the player leaves a failed source alone", () => {
  for (const how of ["error", "stall"] as const)
    assert.deepEqual(run(many(direct, 3), { isLive: true, how }).tried, [1]);
});

test("in a room only a failure leads on, and nothing is marked for later", () => {
  assert.deepEqual(run(many(direct, 3), { inRoom: true, how: "stall" }).tried, [1]);
  assert.deepEqual(run(many(direct, 3), { inRoom: true }).tried.slice(0, 3), [1, 2, 3]);
  assert.ok(many(direct, 3).every((s) => !deadStreams.isStreamDead(s)));
});

test("a room takes its last source again, as it did", () => {
  autoPosition.autoStart(0);
  autoPosition.rememberAutoPick(1, direct(2) as never);
  assert.equal(run(many(direct, 2), { inRoom: true, startAttempt: 1, works: 2 }).end, "plays");
});

test("a source that already played is not replaced", () => {
  const player = openPlayer({ stall: true });
  player.show({ status: "playing", durationSec: 60, firstFrameReady: true });
  player.wait();
  assert.deepEqual(player.next, []);
});

test("a source somebody picked by hand is not replaced", () => {
  const player = openPlayer({ autoFired: false, stall: true });
  player.fail();
  player.wait();
  assert.deepEqual(player.next, []);
});

test("a source picked by hand that failed is not the first one of the next try", () => {
  openPlayer({ source: direct(1), autoFired: false }).fail();
  assert.deepEqual(run(many(direct, 2), { works: 2 }).tried, [2]);
});

test("the last source of a try that gave up is not the first one of the next", () => {
  openPlayer({ source: direct(1), attempt: 5 }).fail();
  assert.ok(deadStreams.isStreamDead(direct(1)));
});

test("a failure and the end of the waiting time open the list once", () => {
  const player = openPlayer({ stall: true });
  player.fail();
  player.wait();
  assert.deepEqual(player.next, [1]);
});
