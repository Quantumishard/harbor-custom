import test from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom";
import { scrollMemory, withEmptyParts } from "./helpers/scroll-page";

const series = { id: "tt1", type: "series", name: "Series" };

function episodePage(page: DomPage) {
  const memory = scrollMemory(page.window);
  const waiting: Array<(data: unknown) => void> = [];
  const settings = { tmdbKey: "" };
  const { EpisodeDetailView } = evaluateModule(
    "src/views/episode-detail.tsx",
    withEmptyParts({
      "@/lib/episode-data-fetcher": {
        fetchEpisodeData: () => new Promise((resolve) => waiting.push(resolve)),
      },
      "@/lib/settings": { useSettings: () => ({ settings }) },
      "@/lib/view": {
        useView: () => ({ ...memory.view, openPicker() {}, goBack() {} }),
        useScrollMemory: memory.useScrollMemory,
      },
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/providers/omdb": { useOmdbScores: () => null, omdbScores: async () => null },
      "@/lib/providers/harbor-imdb": { harborImdbEpisodes: async () => new Map() },
      "@/lib/trakt/ids": { stremioIdToTraktTarget: () => ({ ok: false }) },
    }),
  );
  return {
    ...memory,
    open: (episode: number) =>
      page.render(
        <EpisodeDetailView
          key={episode}
          seriesId="tt1"
          season={1}
          episode={episode}
          seriesMeta={series}
        />,
      ),
    loaded: (episode: number) =>
      page.act(() =>
        waiting.pop()!({ id: episode, seasonNumber: 1, episodeNumber: episode, name: "Pilot" }),
      ),
    leave: () => page.render(<p>a person</p>),
    main: () => page.document.querySelector("main")!,
  };
}

test("Back finds the page of an episode where it was left", () =>
  withDomPage(async (page) => {
    const episode = episodePage(page);
    await episode.open(1);
    await episode.loaded(1);
    assert.equal(episode.main().scrollTop, 0);
    episode.scrollTo(episode.main(), 900);
    await episode.leave();
    await episode.open(1);
    await episode.loaded(1);
    assert.equal(episode.main().scrollTop, 900);
  }));

test("another episode begins at its top", () =>
  withDomPage(async (page) => {
    const episode = episodePage(page);
    await episode.open(1);
    await episode.loaded(1);
    episode.scrollTo(episode.main(), 900);
    await episode.leave();
    await episode.open(2);
    await episode.loaded(2);
    assert.equal(episode.main().scrollTop, 0);
  }));
