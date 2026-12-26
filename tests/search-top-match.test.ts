// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  animeHitMeta,
  animeDuplicateFinder,
  animeTopMatch,
  matchPersonForQuery,
  sameSearchTitle,
  topMatchWithAnime,
} from "../src/lib/search-top-match.ts";
import { metaLooksAnime } from "../src/lib/anime-detect.ts";
import type { Meta } from "../src/lib/cinemeta.ts";
import type { AnimeHit, SearchPerson } from "../src/lib/search.ts";

function hit(name: string, kitsuId: number, year: string): AnimeHit {
  return {
    malId: kitsuId,
    kitsuId,
    format: "TV",
    name,
    year,
    poster: null,
    background: null,
    overview: "",
    score: 8.5,
  };
}

test("an exact or prefix anime title becomes the top match", () => {
  const hits = [
    hit("Rascal Does Not Dream of Santa Claus", 48917, "2025"),
    hit("Rascal Does Not Dream of Bunny Girl Senpai", 41056, "2018"),
    hit("Bleach: Thousand-Year Blood War", 41467, "2022"),
    hit("Bleach: Thousand-Year Blood War - The Separation", 49900, "2023"),
  ];

  assert.equal(animeTopMatch(hits, "Rascal Does Not Dream of Santa Claus")?.meta.id, "kitsu:48917");
  assert.equal(animeTopMatch(hits, "rascal does not dream of")?.meta.id, "kitsu:41056");
  assert.equal(animeTopMatch(hits, "santa claus")?.meta.id, "kitsu:48917");
  assert.equal(
    animeTopMatch(hits, "bleach thousand")?.meta.name,
    "Bleach: Thousand-Year Blood War",
  );
});

test("an anime result opens with everything its source knows", () => {
  const found = { ...hit("Frieren", 7, "2023"), malId: 5, anilistId: 9, overview: "An elf." };
  assert.deepEqual(animeHitMeta({ ...found, poster: "poster.jpg" }), {
    id: "kitsu:7",
    type: "anime",
    name: "Frieren",
    poster: "poster.jpg",
    background: "poster.jpg",
    description: "An elf.",
    releaseInfo: "2023",
    imdbRating: "8.5",
    malId: 5,
    animeFormat: "TV",
  });
  const open = (more: Partial<AnimeHit>) => animeHitMeta({ ...found, ...more });
  assert.equal(open({ poster: "poster.jpg", background: "wide.jpg" })?.background, "wide.jpg");
  assert.equal(open({ score: 0 })?.imdbRating, undefined);
  assert.equal(open({ kitsuId: undefined })?.id, "mal:5");
  assert.equal(open({ kitsuId: undefined, malId: 0 })?.id, "anilist:9");
  assert.equal(open({ kitsuId: undefined, malId: 0, anilistId: undefined }), null);
});

test("anime ranking keeps exact matches, stable ties and unique phrases across scripts", () => {
  const entries = [
    hit("ＡＲＩＡ The Animation", 1, "2005"),
    hit("Aria: The Natural", 2, "2005"),
    hit("Aria 〜未来の私へ〜", 3, ""),
  ];
  assert.equal(animeTopMatch(entries, "aria")?.meta.id, "kitsu:1");
  assert.equal(animeTopMatch(entries, "ＡＲＩＡ THE NATURAL")?.meta.id, "kitsu:2");
  assert.equal(animeTopMatch(entries, "aria-the animation")?.meta.id, "kitsu:1");
  assert.equal(animeTopMatch(entries, "the natural")?.meta.id, "kitsu:2");
  assert.equal(animeTopMatch(entries, "ria the"), null);
  assert.equal(animeTopMatch(entries, "ARIA 未来の私へ")?.meta.id, "kitsu:3");
});

test("an exact top match keeps its source", () => {
  assert.equal(sameSearchTitle("Bleach", "bleach"), true);
  assert.equal(sameSearchTitle("Bleach", "bleach thousand"), false);
  assert.equal(
    sameSearchTitle("Rascal Does Not Dream of Bunny Girl Senpai", "rascal santa claus"),
    false,
  );
});

function title(id: string, name: string, releaseInfo?: string, extra = {}) {
  return {
    id,
    name,
    releaseInfo,
    type: id.includes(":tv:") ? "series" : "movie",
    ...extra,
  } as Meta;
}
const top = (meta: Meta) => ({ kind: "movie" as const, meta, popularity: 1 });

test("an anime that only shares some words does not replace the title people mean", () => {
  const visions = [hit("Star Wars: Visions", 1, "2021")];
  const starWars = top(title("tmdb:movie:1", "Star Wars: Starfighter", "2027"));
  const pick = (query: string, configured: typeof starWars, anime: AnimeHit[], titles: Meta[]) =>
    topMatchWithAnime(configured, animeTopMatch(anime, query), query, titles, metaLooksAnime)?.meta
      .name;
  assert.equal(pick("star wars", starWars, visions, []), "Star Wars: Starfighter");
  assert.equal(pick("star war", starWars, visions, []), "Star Wars: Starfighter");
  assert.equal(pick("star wars visions", starWars, visions, []), "Star Wars: Visions");

  const dune = title("tmdb:movie:2", "Dune", "2021");
  const partThree = top(title("tmdb:movie:3", "Dune: Part Three", "2026"));
  assert.equal(pick("dune", partThree, [hit("DUNE", 2, "")], [dune]), "Dune: Part Three");

  const bleach = top(title("tmdb:tv:4", "Bleach", "2004"));
  const tybw = [hit("Bleach: Thousand-Year Blood War", 3, "2022")];
  assert.equal(pick("bleach thousand", bleach, tybw, []), tybw[0].name);

  const shippuden = top(title("tmdb:tv:5", "Naruto Shippuden", "2007"));
  const naruto = title("tmdb:tv:6", "Naruto", "2002", {
    genres: ["Animation"],
    originalLanguage: "ja",
  });
  assert.equal(pick("naruto", shippuden, [hit("Naruto", 4, "2002")], [naruto]), "Naruto");
});

test("a film is only left out when it is the same work as a listed anime", () => {
  const listed = animeDuplicateFinder(
    [hit("DUNE", 1, ""), hit("One Piece", 2, "1999")],
    metaLooksAnime,
  );
  assert.equal(listed(title("tmdb:movie:1", "Dune", "2021")), false);
  assert.equal(listed(title("tmdb:tv:2", "ONE PIECE", "2023")), false);
  assert.equal(listed(title("tmdb:tv:3", "One Piece", "1999-")), true);
  assert.equal(listed(title("kitsu:12", "One Piece")), true);
  assert.equal(listed(title("tmdb:tv:4", "Frieren", "2023")), false);
  const song = [{ ...hit("DUNE", 1, "2021"), format: "MUSIC" }];
  const sameYear = title("tmdb:movie:1", "Dune", "2021");
  assert.equal(animeDuplicateFinder(song, metaLooksAnime)(sameYear), false);
});

function person(name: string): SearchPerson {
  return { id: 1, name, profile: "/profile.jpg", knownFor: "Cast", popularity: 10 };
}

test("Chainsaw cannot override Chainsaw Man or take Top Match before the anime arrives", () => {
  const query = "chainsaw man";
  const anime = animeTopMatch([hit("Chainsaw Man", 1, "2022")], query);
  assert.equal(anime?.meta.name, "Chainsaw Man");
  assert.equal(matchPersonForQuery([person("Chainsaw")], query), null);
  assert.equal(matchPersonForQuery([person("Chainsaw")], query, anime), null);
});

test("an exact title beats a partial person name while person queries still work", () => {
  const anime = animeTopMatch([hit("Chainsaw Man", 1, "2022")], "chainsaw man");
  assert.equal(matchPersonForQuery([person("Chainsaw Man Jr.")], "chainsaw man", anime), null);
  const actor = person("Keanu Reeves");
  assert.equal(matchPersonForQuery([actor], "keanu re"), actor);
  assert.equal(matchPersonForQuery([actor], "Keanu Reeves"), actor);
});

test("an anime that only starts with the typed words leaves the first place to a film that does too", () => {
  const spider = [hit("Spider Riders", 2619, "2006")];
  assert.equal(animeTopMatch(spider, "spider", [["Spider-Man: No Way Home"], []]), null);
  assert.equal(animeTopMatch(spider, "spider", [[], ["Tarantula", "Spider-Noir"]]), null);
  assert.equal(animeTopMatch(spider, "spider rid", [["Spider-Man"]])?.meta.name, "Spider Riders");
  assert.equal(
    animeTopMatch(spider, "spider", [["The Amazing Spider-Man"]])?.meta.id,
    "kitsu:2619",
  );
  // It holds the typed words too, which must not let it in again.
  const man = [hit("Spider-Man Junior", 1, "2006")];
  assert.equal(animeTopMatch(man, "spider man", [["Spider-Man: Homecoming"]]), null);
});

test("a film named after the anime takes nothing from it", () => {
  const slayer = [hit("Demon Slayer: Kimetsu no Yaiba", 41370, "2019")];
  const own = "Demon Slayer: Kimetsu no Yaiba - Tsuzumi Mansion Arc";
  const first = (films: string[], anime = slayer) =>
    animeTopMatch(anime, "demon slayer", [films])?.meta.id;
  assert.equal(first([own]), "kitsu:41370");
  // The sources put the best known title first, so what follows it is no rival.
  assert.equal(first(["Yaiba", own, "Demon Slayer: Pillar Training"]), "kitsu:41370");
  assert.equal(first(["Demon Slayer: Pillar Training", own]), undefined);
  assert.equal(first([own, "Demon Slayer"]), undefined);

  assert.equal(first([own], [...slayer, hit("Demon Slayer: Kimetsu", 1, "2001")]), "kitsu:1");
  const short = [...slayer, hit("Demon Slayer P", 1, "2001")];
  assert.equal(first(["Demon Slayer: Pillar Training"], short), undefined);
  const dark = [hit("Dark", 1, "2008"), hit("Dark Knight Tale", 2, "2001")];
  assert.equal(animeTopMatch(dark, "dark knight", [["Dark Knight Rises"]]), null);
});

test("a music video leaves the first place to a film of the same name", () => {
  // AniList, Jikan and Kitsu each write the format their own way.
  for (const format of ["MUSIC", "Music", "music"]) {
    const dune = [{ ...hit("DUNE", 36173, "2017"), format }];
    assert.equal(animeTopMatch(dune, "dune", [["Arrival"], ["Arrival", "Dune"]]), null, format);
    assert.equal(
      animeTopMatch(dune, "dune", [["Dune: Part Two"]])?.meta.name,
      "DUNE",
      "the name is exactly the typed word",
    );
  }
  const video = { ...hit("DUNE", 1, "2017"), format: "MUSIC" };
  assert.equal(
    animeTopMatch([video, hit("Dune!", 2, "2018")], "dune", [["Dune"]])?.meta.id,
    "kitsu:2",
  );
  const song = [hit("Dune Song", 2, "2001"), video];
  assert.equal(animeTopMatch(song, "dune", [["Dune"]]), null);
  assert.equal(animeTopMatch(song, "dune", [[]])?.meta.id, "kitsu:1");
});

test("titles are compared by their letters in every script", () => {
  for (const [name, typed] of [
    ["Pokémon", "pokemon"],
    ["Pokemon", "pokémon"],
    ["İstanbul", "istanbul"],
    ["Howl's Moving Castle", "howls moving castle"],
    ["Howl’s Moving Castle", "howl's moving castle"],
    ["Howl‘s Moving Castle", "howl`s moving castle"],
    ["Ёлки", "елки"],
    ["Kış Uykusu", "kis uykusu"],
    ["KIŞ UYKUSU", "kış uykusu"],
    ["Miłość", "milosc"],
    ["Đất rừng phương Nam", "dat rung phuong nam"],
    ["Das weiße Band", "das weisse band"],
    ["進撃の巨人", "進撃の巨人"],
    ["ﾅﾙﾄ", "ナルト"],
    ["Ｎａｒｕｔｏ", "naruto"],
    ["الرِّسَالَة", "الرسالة"],
    // A stretched letter and a small alef.
    ["كـــتاب", "كتاب"],
    ["هٰذا", "هذا"],
    ["أهل الكهف", "اهل الكهف"],
    ["ليلة", "ليله"],
    ["Se7en", "se7en"],
    ["86―EIGHTY-SIX", "86 eighty six"],
    ["??? ", "???"],
  ])
    assert.equal(sameSearchTitle(name, typed), true, `${name} / ${typed}`);

  for (const [name, typed] of [
    // A vowel sign or a voicing mark is another letter, not an ornament.
    ["दिन", "दान"],
    ["กิน", "กัน"],
    ["ガラス", "カラス"],
    ["1984", "1985"],
    ["Blade Runner 2049", "Blade Runner"],
    ["???", "!!!"],
  ])
    assert.equal(sameSearchTitle(name, typed), false, `${name} / ${typed}`);

  assert.equal(animeTopMatch([hit("Pokémon", 1, "1997")], "pokemo")?.meta.id, "kitsu:1");
  // Two letters are too few for a beginning, although each is written with several strokes.
  assert.equal(animeTopMatch([hit("나루토", 1, "2002")], "나루"), null);
  assert.equal(animeTopMatch([hit("Spider Riders", 1, "2006")], "spider", [["Spîder-Man"]]), null);
});
