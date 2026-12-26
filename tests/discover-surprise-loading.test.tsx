import assert from "node:assert/strict";
import test from "node:test";
import type { Meta } from "../src/lib/cinemeta.ts";
import * as filter from "../src/views/discover/surprise-me-filter.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const none = new Set<string>();
const { SurpriseMe } = evaluateModule("src/views/discover/surprise-me.tsx", {
  "lucide-react": { Dices: () => null },
  "@/components/poster": {
    usePosterChain: (_key: string, _id: string, poster: string) => ({ src: poster }),
  },
  "@/lib/i18n": { useT: () => (text: string) => text },
  "@/lib/settings": { useSettings: () => ({ settings: {} }) },
  "@/lib/view": { useView: () => ({ openMeta: () => {} }) },
  "@/lib/image-rung": { artAtWidth: (src: string) => src },
  "@/lib/watched-flag": { useWatchedFlagIds: () => none },
  "@/lib/movie-watched": { useMovieWatchedIds: () => none },
  "@/lib/feed/external-watched": {
    externalWatchedIds: () => none,
    subscribeExternalWatched: () => () => {},
  },
  "@/lib/auth": { useAuth: () => ({ authKey: null }) },
  "@/lib/stremio": {},
  "@/lib/stremio-watched": {},
  "./surprise-me-filter": filter,
});

const titles = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => ({ id: `tt${i}`, type: "movie", name: `Film ${i}`, poster: `/${i}.jpg` }) as Meta,
  );

test("nobody is told that there are no titles while they are still loading", async () => {
  await withDomPage(async (page) => {
    const dice = () => page.document.querySelector<HTMLButtonElement>("button:not([role])")!;
    await page.render(<SurpriseMe pool={[]} loading />);
    const loading = dice().textContent;
    assert.equal(dice().disabled, true);
    await page.render(<SurpriseMe pool={titles(3)} loading={false} />);
    assert.equal(dice().disabled, false);
    assert.equal(dice().textContent, loading);
    await page.render(<SurpriseMe pool={[]} loading={false} />);
    assert.equal(dice().disabled, true);
    assert.notEqual(dice().textContent, loading);
  });
});

test("a picture keeps its place and its width when more titles come in", async () => {
  await withDomPage(async (page) => {
    const places = () =>
      new Map(
        [...page.document.querySelectorAll("img")].map((img, at) => [
          img.src,
          `${at} ${img.style.width}`,
        ]),
      );
    await page.render(<SurpriseMe pool={titles(4)} loading />);
    const before = places();
    assert.equal(before.size, 4);
    await page.render(<SurpriseMe pool={titles(40)} loading={false} />);
    const after = places();
    assert.equal(after.size, 18);
    for (const [src, place] of before) assert.equal(after.get(src), place);
    assert.notEqual([...before.values()][0], "0 ", "the width does not follow from the number");
  });
});
