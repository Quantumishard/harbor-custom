import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import type {
  EpisodeDetail,
  TmdbEpisodeResponse,
} from "../src/lib/providers/tmdb/tmdb-episode-types";

type Get = (apiKey: string, path: string, params: Record<string, string>) => Promise<unknown>;

function load(
  get: Get,
  language = "de",
): typeof import("../src/lib/providers/tmdb/tmdb-episode-details").tmdbEpisodeDetail {
  const source = readFileSync(
    new URL("../src/lib/providers/tmdb/tmdb-episode-details.ts", import.meta.url),
    "utf8",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mocks: Record<string, unknown> = {
    "./tmdb-client": { get, effectiveTmdbLanguage: () => language },
    "./tmdb-image-lang": { imageLangParam: () => "de,en,null" },
  };
  const api: Record<string, unknown> = {};
  new Function("require", "exports", "console", output)(
    (name: string) => {
      if (name in mocks) return mocks[name];
      throw new Error(`Unexpected dependency ${name}`);
    },
    api,
    { ...console, error: () => {} },
  );
  return api.tmdbEpisodeDetail as never;
}

const RESPONSE: TmdbEpisodeResponse = {
  id: 123,
  episode_number: 5,
  season_number: 2,
  name: "Test Episode",
  overview: "Test overview",
  still_path: "/test.jpg",
  air_date: "2024-01-01",
  runtime: 45,
  vote_average: 8.5,
  vote_count: 100,
  credits: {
    cast: [{ id: 1, name: "Lead", character: "Hero", order: 2, profile_path: "/lead.jpg" }],
    guest_stars: [
      { id: 2, name: "Guest", character: "Visitor", order: 1, profile_path: null },
      { id: 1, name: "Lead", character: "Hero", order: 2, profile_path: "/lead.jpg" },
    ],
    crew: [{ id: 9, name: "Dir", job: "Director", department: "Directing", profile_path: null }],
  },
  images: {
    stills: Array.from({ length: 15 }, (_, i) => ({
      aspect_ratio: 1.78,
      file_path: `/still${i}.jpg`,
      height: 1080,
      width: 1920,
      vote_average: i === 0 ? (undefined as unknown as number) : 7.5,
    })),
  },
  external_ids: { imdb_id: "tt1234567" },
};

test("episode details request credits, images and ids in the TMDB language", async () => {
  const calls: Array<[string, string, Record<string, string>]> = [];
  const detail = load(async (...args) => {
    calls.push(args);
    return RESPONSE;
  });
  await detail("key", 42, 2, 5);
  assert.deepEqual(calls, [
    [
      "key",
      "tv/42/season/2/episode/5",
      {
        append_to_response: "credits,images,external_ids",
        language: "de",
        include_image_language: "de,en,null",
      },
    ],
  ]);
});

test("episode details map every field, regulars and guests once each in billing order", async () => {
  const response: TmdbEpisodeResponse = {
    ...RESPONSE,
    credits: {
      cast: [
        { id: 3, name: "Regular", character: "Captain", order: 0, profile_path: "/regular.jpg" },
        { id: 1, name: "Lead", character: "Hero", order: 2, profile_path: "/lead.jpg" },
      ],
      guest_stars: [
        { id: 2, name: "Guest", character: "Visitor", order: 1, profile_path: null },
        { id: 1, name: "Lead", character: "Hero", order: 2, profile_path: "/lead.jpg" },
      ],
      crew: RESPONSE.credits.crew,
    },
    images: {
      stills: [
        { aspect_ratio: 1.5, file_path: "/a.jpg", height: 720, width: 1080, vote_average: 6 },
      ],
    },
  };
  assert.deepEqual(await load(async () => response)("key", 42, 2, 5), {
    id: 123,
    episodeNumber: 5,
    seasonNumber: 2,
    name: "Test Episode",
    overview: "Test overview",
    stillPath: "/test.jpg",
    airDate: "2024-01-01",
    runtime: 45,
    voteAverage: 8.5,
    voteCount: 100,
    imdbId: "tt1234567",
    guestStars: [
      { id: 3, name: "Regular", character: "Captain", order: 0, profilePath: "/regular.jpg" },
      { id: 2, name: "Guest", character: "Visitor", order: 1, profilePath: null },
      { id: 1, name: "Lead", character: "Hero", order: 2, profilePath: "/lead.jpg" },
    ],
    crew: [{ id: 9, name: "Dir", job: "Director", department: "Directing", profilePath: null }],
    stills: [{ aspectRatio: 1.5, filePath: "/a.jpg", height: 720, width: 1080, voteAverage: 6 }],
  });
});

test("episode details ask TMDB for English when no language is set", async () => {
  let sent: Record<string, string> = {};
  const detail = load(async (_key, _path, params) => {
    sent = params;
    return RESPONSE;
  }, "");
  await detail("key", 42, 2, 5);
  assert.equal(sent.language, "en");
});

test("episode details keep at most 12 stills and default a missing vote to 0", async () => {
  const result = (await load(async () => RESPONSE)("key", 42, 2, 5)) as EpisodeDetail;
  assert.equal(result.stills.length, 12);
  assert.equal(result.stills[0].voteAverage, 0);
  assert.equal(result.stills[11].filePath, "/still11.jpg");
});

test("episode details return null when TMDB has nothing or the request throws", async () => {
  assert.equal(await load(async () => null)("key", 42, 2, 5), null);
  assert.equal(
    await load(async () => {
      throw new Error("offline");
    })("key", 42, 2, 5),
    null,
  );
});
