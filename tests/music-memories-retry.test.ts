import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";
import { LATER, cacheParts, down, flaky, json } from "./helpers/flaky-service.ts";

const MBID = "12345678-1234-1234-1234-123456789abc";
const PAGE = `<script type="application/ld+json">${JSON.stringify({
  "@type": "MusicEvent",
  name: "Band live",
  startDate: "2030-01-01T20:00:00Z",
  performer: { "@type": "MusicGroup", name: "Band" },
  url: "https://band.example/e",
  location: { "@type": "Place", name: "Hall", address: { addressLocality: "Town" } },
})}</script>`;
const profile = {
  id: `musicbrainz:artist:${MBID}`,
  name: "Band",
  wikidataId: "Q1",
  links: [{ kind: "official", url: "https://band.example/" }],
};
const image = { entities: { Q1: { claims: { P18: [snak("Band.jpg")] } } } };
function snak(value: string) {
  return { mainsnak: { datavalue: { value } } };
}

/** What is remembered, the first good answer of its service, and how to ask for it. */
const MEMORIES: [what: string, file: string, good: unknown, ask: (m: any) => Promise<unknown>][] = [
  [
    "the labels of an artist",
    "artist-entities",
    json({ releases: [{ title: "Album" }] }),
    async (m) => (await m.loadArtistEntities(profile.id)).releases[0],
  ],
  [
    "the pictures of an artist",
    "artist-gallery",
    json(image),
    async (m) => (await m.loadArtistGallery(profile))[0],
  ],
  [
    "the numbers of an artist",
    "genre-insights",
    json({ nb_fan: 5 }),
    async (m) => (await m.loadGenreArtistStats([{ id: "deezer:artist:1", name: "Band" }]))[0].fans,
  ],
  [
    "the concerts of an artist",
    "artist-extras",
    new Response(PAGE),
    async (m) => (await m.loadArtistExtras(profile)).events[0],
  ],
];

const setUp = (t: any, file: string, service: ReturnType<typeof flaky>) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 9, 1) });
  return evaluateModule(
    `src/lib/music/${file}.ts`,
    quietImports({
      ...cacheParts,
      "@/lib/safe-fetch": { safeFetch: service.fetch, safeFetchBytes: service.fetch },
      "@/lib/secret-store": { loadSecrets: async () => {}, getSecret: () => null },
      "./recording-profile": { scheduleMusicBrainzRequest: (task: () => unknown) => task() },
    }),
  );
};

for (const [what, file, good, ask] of MEMORIES)
  test(`${what}: a failure counts for a minute, not for half an hour`, async (t) => {
    const service = flaky(down(), good);
    const module = setUp(t, file, service);
    assert.ok(!(await ask(module)));
    assert.ok(!(await ask(module)));
    assert.equal(service.asked.length, 1, "not again within the minute");
    t.mock.timers.tick(LATER);
    assert.ok(await ask(module));
    t.mock.timers.tick(LATER);
    assert.ok(await ask(module));
    assert.equal(service.asked.length, 2, "a real answer is kept");
  });

test("a page left before the pictures came does not keep them away", async (t) => {
  const service = flaky(new Error("aborted"), json(image));
  const module = setUp(t, "artist-gallery", service);
  const left = AbortSignal.abort();
  await module.loadArtistGallery(profile, undefined, left);
  assert.equal((await module.loadArtistGallery(profile)).length, 1);
});

test("the portrait of a mix comes a minute after a failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const artists = flaky(new Error("offline"), { canonical: { artwork: "a.jpg" } });
  const { mixArtistPortrait } = evaluateModule(
    "src/lib/music/personal-mixes.ts",
    quietImports({
      ...cacheParts,
      "./artist-authority": { resolveArtist: artists.fetch },
      "./genre-catalog": { genreSearchKey: (name: string) => name },
    }),
  );
  assert.equal(await mixArtistPortrait("Band"), "");
  assert.equal(await mixArtistPortrait("Band"), "");
  assert.equal(artists.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await mixArtistPortrait("Band"), "a.jpg");
});

test("the fans of a genre's artists come a minute after a failure", async (t) => {
  const track = {
    id: 1,
    title: "Song",
    rank: 5,
    duration: 100,
    artist: { id: 7, name: "Band" },
    album: { id: 2, title: "Album" },
  };
  let up = false;
  let asked = 0;
  const service = flaky((url: string) => {
    if (!url.includes("/artists")) return json({ data: [track] });
    asked += 1;
    return up ? json({ data: [{ id: 7, nb_fan: 9 }] }) : down();
  });
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const { loadMusicGenreArtistsPage } = evaluateModule(
    "src/lib/music/discovery.ts",
    quietImports({
      ...cacheParts,
      "@/lib/safe-fetch": { safeFetch: service.fetch },
      "./genre-catalog": { musicGenre: () => ({ id: 1, slug: "x", deezerId: 1 }) },
      "./genre-editorial": { EDITORIAL_SCENES: {} },
    }),
  );
  const fans = async () => (await loadMusicGenreArtistsPage(1, 0)).artists[0]?.fans;
  assert.equal(await fans(), 0);
  up = true;
  assert.equal(await fans(), 0);
  assert.equal(asked, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await fans(), 9);
});
