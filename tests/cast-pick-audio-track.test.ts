import assert from "node:assert/strict";
import test from "node:test";
import * as castSource from "../src/lib/cast/cast-source.ts";
import * as deviceCaps from "../src/lib/cast/device-caps.ts";
import { hookHarness } from "./helpers/hook-harness.ts";

const tv = { id: "tv", name: "TV", host: "192.0.2.5", port: 7676, kind: "dlna" } as const;
const SOURCE = "https://example.test/movie.mkv";

function pick(audioTracks: object[], mpvOrdinal: number | null, resolvedUrl = SOURCE) {
  const loads: any[] = [];
  let asked = 0;
  const h = hookHarness("src/views/player/hooks/use-cast-pick.ts", "useCastPick", {
    "@/lib/cast": { guessContentType: () => "video/x-matroska" },
    "@/lib/cast/device-caps": deviceCaps,
    "@/lib/cast/cast-preferences": {
      castOptionsFor: () => ({}),
      getCastPreferences: () => ({
        look: { sizePercent: 100, color: "", lift: 0, background: false },
      }),
      rememberCastDevice: () => undefined,
    },
    "@/lib/cast/cast-source": castSource,
    "@/lib/debrid/registry": {},
    "@/lib/i18n": { t: (key: string) => key },
    "@/lib/player/mpv-properties": {
      readMpvEmbeddedAudioOrdinal: async () => {
        asked += 1;
        return mpvOrdinal;
      },
    },
    "@/lib/player/playback-clock": { getPlaybackPosition: () => 754 },
    "../cast-resolve": {
      resolveCompatibleCastUrl: async () => ({
        kind: resolvedUrl === SOURCE ? "transcode" : "swapped",
        url: resolvedUrl,
        reasons: [],
        caps: { label: "TV" },
        profile: {},
        alt: {},
      }),
    },
    "./use-cast-session": { localizedFfmpegInstallStep: () => "" },
  });
  const params = {
    src: { url: SOURCE, title: "Movie", meta: { id: "tt1", poster: null } },
    debrids: [],
    snapRef: { current: { audioTracks, subtitleTracks: [], videoWidth: 1920, videoHeight: 1080 } },
    bridgeRef: { current: null },
    settings: {},
    castChoices: {
      audioChoice: "auto",
      subtitleChoice: "off",
      subtitleFile: null,
      burnSubs: false,
    },
    closeCastMenu() {},
    pickCastDevice: async (_device: unknown, options: unknown) => {
      loads.push(options);
    },
    setCastErrorInfo() {},
  };
  return { loads, asked: () => asked, run: () => h.render(params).onPickDevice(tv) };
}

const unselected = [
  { id: "1", selected: false, external: false },
  { id: "2", selected: false, external: false },
];

test("a snapshot without a selected audio track casts the track mpv is playing", async () => {
  const playing = pick(unselected, 1);
  await playing.run();
  assert.equal(playing.loads[0].audioTrackOrdinal, 1);
  const unknown = pick([], null);
  await unknown.run();
  assert.equal(unknown.loads[0].audioTrackOrdinal, undefined);
});

test("a selected track or a swapped stream does not ask mpv", async () => {
  const selected = pick(
    [
      { id: "1", selected: false, external: false },
      { id: "2", selected: true, external: false },
    ],
    0,
  );
  await selected.run();
  assert.equal(selected.loads[0].audioTrackOrdinal, 1);
  const swapped = pick(unselected, 1, "https://example.test/other.mp4");
  await swapped.run();
  assert.equal(swapped.loads[0].audioTrackOrdinal, undefined);
  assert.equal(selected.asked() + swapped.asked(), 0);
});
