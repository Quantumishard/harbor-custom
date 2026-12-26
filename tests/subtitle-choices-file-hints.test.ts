import assert from "node:assert/strict";
import test from "node:test";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";
import * as providerLabel from "../src/lib/subtitles/provider-label.ts";
import * as fileHints from "../src/lib/subtitles/file-hints.ts";
import type { SubSearchQuery } from "../src/lib/subtitles/types.ts";

function choicesHarness() {
  const queries: SubSearchQuery[] = [];
  const harness = hookHarness(
    "src/views/play-picker/hooks/use-subtitle-choices.ts",
    "useSubtitleChoices",
    {
      "@/lib/auth": { useAuth: () => ({ authKey: null }) },
      "@/lib/subtitles/addon-source": { gatherSubtitleAddons: async () => [] },
      "@/lib/subtitles/language": { languageName: (lang: string) => lang },
      "@/lib/subtitles/provider-label": providerLabel,
      "@/lib/subtitles/file-hints": fileHints,
      "@/lib/subtitles/search": {
        rankSubtitleCandidates: (results: unknown[]) => results,
        searchSubtitles: async (query: SubSearchQuery) => {
          queries.push(query);
          return [];
        },
      },
      "@/lib/subtitles/anime-numbering": { resolveAnimeSearchCoords: async () => null },
      "@/lib/settings": {
        useSettings: () => ({
          settings: {
            preferredSubLangs: ["English"],
            subProvidersEnabled: {},
            subdlApiKey: "",
            subsourceApiKey: "",
          },
        }),
      },
      "@/lib/streams/stream-ids": { buildStreamIds: () => ["tt100"] },
    },
  );
  return { harness, queries };
}

const labels = {
  title: "Movie 2024",
  parsedTitle: "Movie",
  source: "WEB-DL",
  resolution: "1080p",
  releaseGroup: "GROUP",
};

test("the subtitle step before playback sends only a real file name", async () => {
  const opaque = choicesHarness();
  opaque.harness.render({
    url: "https://addon.test/play/opaque",
    meta: { id: "tt100", type: "movie", name: "Movie" },
    streamRef: labels,
  });
  await flushPromises();
  assert.equal(opaque.queries.length, 1);
  assert.equal(opaque.queries[0].filename, undefined);

  const named = choicesHarness();
  named.harness.render({
    url: "https://addon.test/play/opaque",
    meta: { id: "tt100", type: "movie", name: "Movie" },
    streamRef: { ...labels, resolvedFilename: "Movie.2024.1080p.WEB-DL-GROUP.mkv" },
  });
  await flushPromises();
  assert.equal(named.queries[0].filename, "Movie.2024.1080p.WEB-DL-GROUP.mkv");
});

test("the subtitle step before playback sends the file's hash and size", async () => {
  const run = choicesHarness();
  run.harness.render({
    url: "https://addon.test/play/opaque",
    meta: { id: "tt100", type: "movie", name: "Movie" },
    streamRef: { ...labels, videoHash: "8e245d9679d31e12", videoSize: 652_174_912 },
  });
  await flushPromises();
  assert.equal(run.queries[0].videoHash, "8e245d9679d31e12");
  assert.equal(run.queries[0].videoSize, 652_174_912);
});
