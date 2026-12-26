import assert from "node:assert/strict";
import test from "node:test";
import { emptySnapshot } from "../src/lib/player/bridge";
import * as loadIdentity from "../src/lib/player/load-identity";
import * as playbackEnd from "../src/lib/player/playback-end";
import { hookHarness } from "./helpers/hook-harness";

const film = (host: string) => ({
  url: `https://${host}/film.mkv`,
  meta: { id: "tt1", type: "movie" },
  subtitles: [],
  streamRef: { addonId: host },
});
const first = film("first.test");
const second = film("second.test");

/** Somebody watched the first source for a minute; `refused` is how it ended, if it did. */
function player(refused?: number) {
  let position = 0;
  let tell = () => {};
  const marked: { host: string; status: number }[] = [];
  const loads: string[] = [];
  const hook = hookHarness(
    "src/views/player/hooks/use-auto-retry.ts",
    "useAutoRetry",
    {
      "@/lib/player/playback-clock": {
        getPlaybackPosition: () => position,
        getPlaybackBuffered: () => 0,
        subscribePlaybackClock: (listener: () => void) => {
          tell = listener;
          return () => {};
        },
        usePlaybackFlag: (read: () => boolean) => read(),
      },
      "@/lib/player/playback-end": playbackEnd,
      "@/lib/player/local-url": { isLocalUrl: () => false },
      "@/lib/player/load-identity": loadIdentity,
      "@/lib/player/continue-playback": {},
      "@/lib/picker-cache": { clearOnePickerCache() {} },
      "@/lib/playback-history": {},
      "@/lib/streams/selection": {},
      "@/lib/streams/resolve": {},
      "@/lib/stream-proxy": { registerStreamProxy: () => new Promise(() => {}) },
      "@/lib/stremio-server": {},
      "@/lib/torrent/engine-stats": { GENUINE_FAILURE_WINDOW_MS: 1 },
      "../next-source": {
        markSourceDead: (src: typeof first, status: number) =>
          marked.push({ host: src.streamRef.addonId, status }),
        openNextSource() {},
      },
      "../player-utils": { MAX_AUTORETRY_ATTEMPTS: 4, NEVER_STARTED_CEILING_MS: 75_000 },
    },
    {
      window: { setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {} },
      console: { warn() {} },
    },
  );
  const activeSrcRef = { current: first };
  const activeUrlRef = { current: first.url };
  const loadStateRef = { current: { token: 0, switching: false, committed: false } };
  const bridgeRef = {
    current: { load: async ({ url }: { url: string }) => void loads.push(url), destroy() {} },
  };
  const render = (snap: object) =>
    hook.render({
      bridgeRef,
      src: first,
      snap: { ...emptySnapshot, ...snap },
      stremioServerTranscode: false,
      instantPlay: false,
      inRoom: false,
      debrids: [],
      selfFrameReadyRef: { current: true },
      exitPlayback() {},
      openPicker() {},
      engineFailure: false,
      isP2pEngine: false,
      engineStats: null,
      activeUrlRef,
      activeSrcRef,
      loadStateRef,
      activeBaseUrl: activeSrcRef.current.url,
    });
  const clock = (at: number) => {
    position = at;
    tell();
  };
  render({ status: "loading" });
  render({ status: "playing", firstFrameReady: true, positionSec: 60, durationSec: 5400 });
  clock(60);
  if (refused) render({ status: "error", errorCode: "network", errorHttpStatus: refused });
  return {
    loads,
    marked,
    render,
    /** The second source takes the bridge, while the clock still tells of the first for a moment. */
    switched(snap: object = { status: "loading" }) {
      loadStateRef.current = { token: 1, switching: true, committed: false };
      render({ status: "loading", firstFrameReady: true });
      clock(61);
      render({ status: "loading" });
      position = 0;
      loadStateRef.current = { token: 1, switching: false, committed: true };
      activeSrcRef.current = second;
      activeUrlRef.current = second.url;
      render(snap);
    },
  };
}

test("a source one switched to that fails at its start is tried again, not called broken off", () => {
  const h = player();
  h.switched();
  h.render({ status: "error", errorCode: "network" });
  assert.deepEqual(h.loads, [second.url]);
  assert.equal(h.render({ status: "error", errorCode: "network" }).sourceError, null);
});

test("and so is one that has failed by the time it takes over", () => {
  const h = player();
  h.switched({ status: "error", errorCode: "network" });
  assert.deepEqual(h.loads, [second.url]);
});

test("what the source before was answered is not said of the one switched to", () => {
  const h = player(404);
  assert.deepEqual(h.marked, [{ host: "first.test", status: 404 }]);
  h.switched();
  h.render({ status: "error", errorCode: "network" });
  assert.deepEqual(h.loads, [second.url]);
  assert.equal(h.marked.length, 1);
});

test("the source one switched to is the one that is marked when it is refused", () => {
  const h = player();
  h.switched();
  h.render({ status: "error", errorCode: "network", errorHttpStatus: 410 });
  assert.deepEqual(h.marked, [{ host: "second.test", status: 410 }]);
});

test("the way on after it starts at the place of the film", () => {
  const h = player();
  h.switched();
  assert.equal(h.render({ status: "error", errorCode: "network" }).placeMs, 61_000);
});
