import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { clearMediaCache, mediaCacheStats, saveMedia } from "../src/lib/media-cache.ts";
import { tmdbTvUpcoming } from "../src/lib/providers/tmdb/tmdb-calendar.ts";
import { tmdbSeasonEpisodes } from "../src/lib/providers/tmdb/tmdb-details.ts";

const day = (from: number) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
const person = (id: number) => ({
  id,
  name: `Somebody ${id}`,
  original_name: `Somebody ${id}`,
  character: "A guest with a name",
  job: "Writer",
  credit_id: `5256c8a019c2956ff60480${id}`,
  profile_path: `/a-long-name-of-a-picture-${id}.jpg`,
});
const people = Array.from({ length: 20 }, (_, id) => person(id));
const episode = (n: number) => ({
  id: 100 + n,
  episode_number: n,
  season_number: 2,
  name: `Part ${n}`,
  overview: "What happens in it.",
  still_path: `/still-${n}.jpg`,
  air_date: day(n),
  runtime: 45,
  vote_average: 8.1,
  vote_count: 9,
  production_code: "",
  episode_type: "standard",
  show_id: 7,
  crew: people,
  guest_stars: people,
});
const season = { id: 1, name: "Season 2", networks: people, episodes: [1, 2, 3].map(episode) };
const show = { id: 7, name: "A show", next_episode_to_air: { season_number: 2 }, seasons: [] };

test("of a season only what Harbor reads is kept, and that reads as before", async () => {
  const usual = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const inSeason = String(input instanceof Request ? input.url : input).includes("/season/");
    if (inSeason) asked++;
    return new Response(JSON.stringify(inSeason ? season : show), { status: 200 });
  }) as typeof fetch;
  try {
    await clearMediaCache();
    // What an older Harbor kept, with everybody in it, is not taken into memory again.
    const address = "https://api.themoviedb.org/3/tv/7/season/2?api_key=key&language=en";
    await saveMedia("tmdb-resource", [address], season);
    const before = (await mediaCacheStats()).memoryBytes;
    const fresh = await tmdbSeasonEpisodes("key", 7, 2, "en");
    assert.deepEqual(fresh[2], {
      id: 103,
      episodeNumber: 3,
      seasonNumber: 2,
      name: "Part 3",
      overview: "What happens in it.",
      nameLanguage: fresh[2].nameLanguage,
      overviewLanguage: fresh[2].overviewLanguage,
      stillPath: "/still-3.jpg",
      airDate: day(3),
      runtime: 45,
      voteAverage: 8.1,
    });
    assert.deepEqual(
      await tmdbSeasonEpisodes("key", 7, 2, "en"),
      fresh,
      "the kept one says so too",
    );
    assert.equal(asked, 1);
    const memoryBytes = (await mediaCacheStats()).memoryBytes - before;
    assert.ok(memoryBytes < 1_000, `${memoryBytes} bytes in memory for three episodes`);

    const soon = await tmdbTvUpcoming("key", 7, (date) => date > day(0));
    assert.deepEqual(
      soon?.episodes.map((e) => [e.season, e.number, e.name, e.airDate, e.overview, e.voteAverage]),
      [1, 2, 3].map((n) => [2, n, `Part ${n}`, day(n), "What happens in it.", 8.1]),
    );
  } finally {
    globalThis.fetch = usual;
    await clearMediaCache();
  }
});
