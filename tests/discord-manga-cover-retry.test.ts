import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky, turns } from "./helpers/flaky-service.ts";

const covers = (anilist: ReturnType<typeof flaky>) => {
  const { mangaDiscordCover } = evaluateModule("src/lib/discord/manga-cover.ts", {
    ...cacheParts,
    "@/lib/anilist/client": { anilistRequest: anilist.fetch },
    "@/lib/manga/api": {},
    "@/lib/manga/art-cache": { readArt: () => null, writeArt: () => {} },
    "@/lib/manga/title": {
      stripColorTag: (title: string) => title,
      mangaSearchTitle: (title: string) => title,
    },
  });
  return async () => {
    mangaDiscordCover(null, "Berserk");
    await turns();
    return mangaDiscordCover(null, "Berserk");
  };
};
const COVER = "https://img.example/berserk.jpg";
const found = {
  m: { media: [{ title: { romaji: "Berserk" }, coverImage: { extraLarge: COVER } }] },
};

test("a manga cover AniList did not answer for is looked up again a minute later", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const anilist = flaky(new Error("offline"), found);
  const cover = covers(anilist);
  assert.equal(await cover(), undefined);
  assert.equal(await cover(), undefined);
  assert.equal(anilist.asked.length, 1, "not again within the minute");
  t.mock.timers.tick(LATER);
  assert.equal(await cover(), COVER);
});

test("a manga AniList does not know is not looked up again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const anilist = flaky({ m: { media: [] } });
  const cover = covers(anilist);
  await cover();
  t.mock.timers.tick(LATER);
  assert.equal(await cover(), undefined);
  assert.equal(anilist.asked.length, 1);
});
