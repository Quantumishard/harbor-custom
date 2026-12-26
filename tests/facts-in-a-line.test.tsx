import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import type { ReactElement } from "react";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

// "• Comedy · Family": a film without a year began its line with a lonely dot, and where a line
// broke, a dot could stand alone in it. The dot belongs to the gap before a fact now. That the gap
// at the start of a line is cut off needs a real layout, so it was looked at in the running app.

const noop = () => {};
const FACTS = "src/components/facts.tsx";
const facts = existsSync(FACTS) ? evaluateModule(FACTS, {}) : {};
const { Facts } = facts;

const words = (line: Element) => [...line.children].map((fact) => fact.textContent ?? "");

test("a fact that is not there leaves nothing behind", async () => {
  const Nobody = () => null;
  const none = "" as string;
  await withDomPage(async ({ document, render }) => {
    const root = document.getElementById("root")!;
    await render(
      <Facts>
        {none && <span>year</span>}
        {null}
        <b>12 min</b>
        {false}
        <Nobody />
        {["Drama", "Comedy"].map((genre) => (
          <span key={genre}>{genre}</span>
        ))}
        8.1
      </Facts>,
    );
    const line = root.firstElementChild!;
    const shown = [...line.children].filter((fact) => fact.childNodes.length > 0);
    assert.equal(shown.map((fact) => fact.textContent).join("|"), "12 min|Drama|Comedy|8.1");
    // What draws nothing takes its place, and the dot in it, along.
    for (const fact of line.children) assert.ok(fact.classList.contains("empty:hidden"));
    assert.equal(line.children.length, 5);
  });
});

test("without any fact there is no line", async () => {
  await withDomPage(async ({ document, render }) => {
    const root = document.getElementById("root")!;
    await render(<Facts>{null}</Facts>);
    assert.equal(root.childNodes.length, 0);
  });
});

const film = {
  id: "tt0000001",
  type: "movie",
  name: "Title",
  background: "https://art.test/b.jpg",
};
const everywhere = {
  "@/components/facts": facts,
  "@/lib/i18n": { useT: () => (text: string) => text },
  "@/lib/view": { useView: () => ({ openMeta: noop, openPicker: noop }) },
  "@/lib/visibility": { observe: () => noop, usePageVisible: () => false },
  "@/lib/settings": { useSettings: () => ({ settings: { showImdbBadge: true } }) },
  "@/lib/cinemeta": { meta: async () => null, narrowMediaType: (type: string) => type },
  "@/lib/trailer-resolver": { resolveTrailerCandidates: async () => [] },
  "@/lib/trailer": { fetchFirstTrailer: async () => null, resolveTrailerQuality: () => "720p" },
  "@/lib/use-trailer-video": { useTrailerVideo: () => ({ slot: null, ready: false }) },
  "@/lib/imdb-rating": { useImdbRating: () => "7.5" },
  "@/lib/use-localized-overview": { useLocalizedOverview: () => "What it is about." },
  "@/lib/live-imdb": { useLiveImdbRating: () => ({ value: "7.5", isImdb: false }) },
};
const known = {
  releaseInfo: "2026",
  runtime: "100 min",
  genres: ["Comedy", "Family"],
};
const heroes: [name: string, draw: (meta: object) => ReactElement][] = [
  [
    "cinema-hero",
    (meta) => {
      const { CinemaHero } = evaluateModule(
        "src/components/cinema-hero.tsx",
        quietImports(everywhere),
      );
      return <CinemaHero slides={[meta]} eyebrow="Tonight" />;
    },
  ],
  [
    "feed-hero",
    (meta) => {
      const { FeedHero } = evaluateModule("src/components/feed-hero.tsx", quietImports(everywhere));
      return <FeedHero item={{ meta }} position={0} total={1} onSkip={noop} />;
    },
  ],
];

const g = globalThis as Record<string, unknown>;
test.before(() => {
  g.Image = class {};
  g.cancelAnimationFrame = noop;
});
test.after(() => {
  delete g.Image;
  delete g.cancelAnimationFrame;
});

for (const [name, hero] of heroes) {
  for (const missing of ["releaseInfo", "runtime", "genres", undefined] as const) {
    test(`${name}: every part of the line says something (without: ${missing})`, async () => {
      await withDomPage(async ({ document, render }) => {
        const root = document.getElementById("root")!;
        await render(hero({ ...film, ...known, ...(missing && { [missing]: undefined }) }));
        const line = [...root.querySelectorAll("div")]
          .filter((el) => /7\.5|100 min/.test(el.textContent ?? ""))
          .at(-1)!;
        const parts = words(line);
        assert.equal(parts.length, missing ? 3 : 4, parts.join("|"));
        for (const part of parts) assert.match(part, /[\p{L}\d]/u);
      });
    });
  }
}
