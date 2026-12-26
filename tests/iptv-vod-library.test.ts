// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import type { IptvChannel, IptvPlaylist } from "../src/lib/iptv/types.ts";
import { buildVodLibrary } from "../src/lib/iptv/vod.ts";

const library = (kind: "movie" | "series", names: string[]) => {
  const channels = names.map((name, i): IptvChannel => ({
    id: `fixture-${i}`,
    tvgId: null,
    name,
    logo: null,
    group: null,
    url: `https://fixture.invalid/${kind}/${i}.mkv`,
    catchupSource: null,
    durationSec: null,
    attrs: {},
  }));
  const playlist: IptvPlaylist = {
    id: "p",
    name: "Fixture",
    url: "https://fixture.invalid/list.m3u",
    epgUrl: null,
    channels,
    fetchedAt: 0,
    groups: [],
  };
  return buildVodLibrary([playlist], new Map());
};

const scripts = {
  Arabic: ["الفيل الأزرق", "ولاد رزق", "كازابلانكا"],
  Cyrillic: ["Текст", "Холоп", "Лёд"],
  Chinese: ["流浪地球", "少年的你", "哪吒之魔童降世"],
  Greek: ["Ευτυχία", "Η Μπαλάντα", "Φαντασία"],
  "Hindi, where only the vowel signs differ": ["काल", "कील", "कूल"],
  "Thai, where only the tone marks differ": ["ขาว", "ข่าว", "ข้าว"],
  symbols: ["???", "!!!", "***"],
  "Latin, where only the number differs": ["Saga 1", "Saga 2", "Saga 3"],
};

for (const [script, titles] of Object.entries(scripts)) {
  test(`movies of one year stay apart: ${script}`, () => {
    const found = library(
      "movie",
      titles.map((title) => `${title} (2019)`),
    ).movies.map((m) => m.title);
    assert.deepEqual([...found].sort(), [...titles].sort());
  });

  test(`series stay apart and get their own id: ${script}`, () => {
    const { series } = library(
      "series",
      titles.flatMap((title) => [`${title} S01 E01`, `${title} S01 E02`]),
    );
    assert.deepEqual(series.map((s) => s.title).sort(), [...titles].sort());
    assert.deepEqual(
      series.map((s) => s.episodes.length),
      [2, 2, 2],
    );
    assert.equal(new Set(series.map((s) => s.id)).size, 3);
  });
}

const ids = (titles: string[]) =>
  Object.fromEntries(
    library(
      "series",
      titles.map((title) => `${title} S01 E01`),
    ).series.map((s) => [s.title, s.id.replace("vod:series:p:", "")]),
  );

test("a series keeps the id its saved progress is under", () => {
  assert.deepEqual(
    ids(["The Wire", "Am\u00e9lie", "\u00c9", "Naruto \u0646\u0627\u0631\u0648\u062a\u0648"]),
    {
      "The Wire": "the-wire",
      "Am\u00e9lie": "am-lie",
      "\u00c9": "\u00e9",
      "Naruto \u0646\u0627\u0631\u0648\u062a\u0648": "naruto",
    },
  );
});

test("series that shared an id are told apart the same way in any order", () => {
  const titles = ["Am\u00e9lie", "Am\u00e8lie", "am-lie"];
  const expected = {
    "Am\u00e9lie": "am\u00e9lie",
    "Am\u00e8lie": "am\u00e8lie",
    "am-lie": "am-lie",
  };
  assert.deepEqual(ids(titles), expected);
  assert.deepEqual(ids([...titles].reverse()), expected);
});

test("copies of one movie still count as one", () => {
  const copies = [
    ["EN - Joker (2019)", "4K - JOKER (2019)", "Joker. (2019) 1080p"],
    ["AR - ولاد رزق (2019)", "ولاد رزق (2019) 1080p"],
    ["Amélie (2001)", "Ame\u0301lie (2001)"],
  ];
  for (const names of copies) assert.equal(library("movie", names).movies.length, 1, names[0]);
});

test("the same title from another year is another movie", () => {
  assert.equal(library("movie", ["Дюна (1984)", "Дюна (2021)"]).movies.length, 2);
});
