// @ts-nocheck -- Node fetch stand-ins are outside the browser tsconfig.
import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { fetchAniListAiringCalendar } from "../src/lib/anilist/airing.ts";
import { anilistAnimeSearch } from "../src/lib/anilist/browse.ts";
import { anilistCharacterSearch } from "../src/lib/anilist/character.ts";
import { anilistFranchise } from "../src/lib/anilist/relations.ts";
import { anilistMediaToMeta } from "../src/lib/anilist/to-meta.ts";
import { ebookDetail } from "../src/lib/ebook/api.ts";
import { decodeEntities, htmlToText } from "../src/lib/html-text.ts";
import { kitsuAnime, kitsuEpisodes, kitsuSimilarByGenres } from "../src/lib/providers/kitsu.ts";
import { tvmazeEpisodes } from "../src/lib/providers/tvmaze.ts";
import { searchAnime } from "../src/lib/search.ts";

const RAW =
  "<br>\n<i>They</i> are called &ldquo;Spider Riders&rdquo;.<br><br>The spy &lt;Twilight&gt; &amp; Ky&#333;ko&#039;s cat &#x2014; &amp;lt;3 &unknown;";
const TEXT = "They are called “Spider Riders”. The spy <Twilight> & Kyōko's cat — &lt;3 &unknown;";

const media = {
  id: 2619,
  idMal: 2619,
  type: "ANIME",
  format: "TV",
  isAdult: false,
  title: { english: "Spider Riders", romaji: "Spider Riders", userPreferred: "Spider Riders" },
  coverImage: { large: null, extraLarge: null },
  description: RAW,
};

globalThis.location ??= new URL("http://localhost/");
/** Answers every request with the description above, in the shape the asked source has. */
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  const query = init?.body ? String(init.body) : "";
  let body = {};
  if (url.includes("tvmaze"))
    body = [{ season: 1, number: 1, airdate: "2026-01-01", summary: RAW }];
  else if (url.includes("kitsu.io")) {
    const one = {
      id: "7",
      attributes: {
        canonicalTitle: "Danmachi",
        synopsis: "Bell &amp; Hestia play <Orario>.\n\nIt&rsquo;s late.",
      },
    };
    // Only the question for one title is answered with one, every other with a list.
    body = { data: /\/anime\/\d+\?/.test(url) ? one : [one] };
  } else if (query.includes("airingSchedules"))
    body = {
      data: {
        Page: {
          pageInfo: { hasNextPage: false },
          airingSchedules: [{ airingAt: 1_767_225_600, episode: 1, media }],
        },
      },
    };
  else if (query.includes("characters("))
    body = {
      data: {
        c: { characters: [{ name: { full: "Hunter" }, media: { edges: [{ node: media }] } }] },
      },
    };
  else if (query.includes("relations"))
    body = { data: { Media: { relations: { edges: [{ relationType: "SEQUEL", node: media }] } } } };
  else if (query.includes("staff")) body = { data: { Media: media } };
  else if (query) body = { data: { Page: { media: [media] } } };
  else if (url.includes("mappings")) body = { mappings: { anilist_id: 1, kitsu_id: 7 } };
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
};

const places = {
  "the search": async () => (await anilistAnimeSearch("spider"))[0].overview,
  "a list": async () => anilistMediaToMeta(media).description,
  "the calendar": async () => (await fetchAniListAiringCalendar(2026, 0))[0].overview,
  "a character's titles": async () => (await anilistCharacterSearch("hunter"))[0].anime[0].overview,
  "a franchise": async () => (await anilistFranchise(7))[0].description,
  "an eBook": async () => (await ebookDetail("anilist:2619")).description,
  "TVmaze's episodes": async () => (await tvmazeEpisodes(1))[0].summary,
};

for (const [place, read] of Object.entries(places)) {
  test(`a description in ${place} shows letters, not the codes for them`, async () => {
    // Where a line ends is each place's own choice.
    assert.equal((await read()).replace(/\s+/g, " "), TEXT);
  });
}

const kitsuPlaces = {
  "the search": async () =>
    (await searchAnime("spider")).find((hit) => hit.kitsuId === 7)?.overview,
  "the page of a title": async () => (await kitsuAnime(7))?.synopsis,
  "similar titles": async () => (await kitsuSimilarByGenres(["action"], 1))[0]?.description,
  "an episode": async () => (await kitsuEpisodes(7))[0]?.synopsis,
};
for (const [place, read] of Object.entries(kitsuPlaces)) {
  test(`a story from Kitsu shows letters too, and keeps its plain text: ${place}`, async () => {
    assert.equal(await read(), "Bell & Hestia play <Orario>.\n\nIt’s late.");
  });
}

test("the description of an eBook keeps its paragraphs", async () => {
  assert.match(await places["an eBook"](), /”\.\nThe spy/);
});

test("two paragraphs do not stick together", () => {
  assert.equal(htmlToText("<p>The end.</p><p>Next week.</p>"), "The end. Next week.");
  assert.equal(htmlToText("The end.<BR>Next week.</P>Then."), "The end. Next week. Then.");
});

test("every code turns into its letter", () => {
  const letters = {
    "&amp;&lt;&gt;&quot;&apos;": "&<>\"'",
    "a&nbsp;b": "a b",
    "&ldquo;&rdquo;&lsquo;&rsquo;&ndash;&mdash;&hellip;": "“”‘’–—…",
    "&AMP;&#X27;&#x27;&#39;": "&'''",
    "&auml;&Ouml;&eacute;&Egrave;&ntilde;&ccedil;&ocirc;&Aring;": "äÖéÈñçôÅ",
    // Windows has signs where Unicode has none, and browsers read them so.
    "&#128;&#146;&#x96;&#159;": "€’–Ÿ",
  };
  for (const [codes, text] of Object.entries(letters)) assert.equal(decodeEntities(codes), text);
});

test("a code that names no letter stays as it is", () => {
  for (const code of [
    "&#x110000;",
    "&#xyz;",
    "&unknown;",
    "&constructor;",
    "&quml;",
    "&amp",
    "AT&T; & co",
  ])
    assert.equal(decodeEntities(code), code);
});
