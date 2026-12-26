import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness.ts";

for (const scene of [true, false]) {
  test(`only the episode cards subscribe to mapped facts and stills (scene ${scene})`, () => {
    const requests = [];
    const file = "src/views/big-picture/detail/use-bp-episode-strip.ts";
    const deps = {
      "../../home/scene-home": { sceneHomeEnabled: () => scene },
      "@/lib/episode-absolute": { seasonOffsets: () => new Map() },
      "@/lib/settings": { useSettings: () => ({ settings: {} }) },
      "@/lib/spoilers": { episodeSpoilerMasks: () => new Map() },
      "@/lib/manual-watched": {
        isManuallyWatched: () => false,
        remoteWatchedKeys: () => new Set(),
        subscribeManualWatched: () => () => {},
      },
      "@/lib/stremio": {},
      "../bp-episode-ids": { bpPlayEpisode: (v) => v },
      "../bp-episode-window": { useBpEpisodeWindow: () => ({ base: 0, end: 1 }) },
      "../use-bp-episode-art": {
        useBpEpisodeArt: (meta, refs, season) => {
          requests.push([meta.id, refs.map((r) => [r.season, r.episode]), season]);
          return new Map([["first", ["cover"]]]);
        },
      },
      "./use-bp-episode-facts": {
        useBpEpisodeFacts: (id, season, imdb) => {
          requests.push([id, season, imdb]);
          return new Map([["3:5", { name: "mapped" }]]);
        },
      },
    };
    const strip = hookHarness(file, "useBpEpisodeStrip", deps);
    const state = strip.render({
      meta: {
        id: "show",
        videos: [
          { id: "first", season: 1, episode: 1, imdbSeason: 3, imdbEpisode: 5 },
          { id: "second", season: 1, episode: 2, imdbSeason: 3, imdbEpisode: 6 },
        ],
      },
      enabled: true,
      tvId: 12,
      imdbId: "imdb",
      ids: {},
    });
    assert.equal(state.active, 3);
    assert.deepEqual(requests, []);
    const cards = hookHarness(file, "useBpEpisodeMedia", deps);
    const { stillsOf, factOf } = cards.render(state);
    assert.deepEqual(requests, [
      [
        "show",
        scene
          ? [
              [3, 5],
              [3, 6],
            ]
          : [[3, 5]],
        3,
      ],
      [12, 3, "imdb"],
    ]);
    assert.deepEqual(stillsOf(state.all[0]), ["cover"]);
    assert.equal(factOf(state.all[0]).name, "mapped");
    assert.equal(factOf(state.all[1]), undefined);
    assert.deepEqual(stillsOf(state.all[1]), []);
    cards.unmount();
    strip.unmount();
  });
}
