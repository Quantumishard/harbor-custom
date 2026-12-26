// @ts-expect-error Node test types are outside the browser tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are outside the browser tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are outside the browser tsconfig.
import test from "node:test";
import ts from "typescript";

function transpile(relPath: string, requireFn: (id: string) => unknown) {
  const source = readFileSync(new URL(`../src/lib/${relPath}`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports: Record<string, any> = {};
  new Function("require", "exports", js)(requireFn, exports);
  return exports;
}

const title = transpile("manga/title.ts", () => {
  throw new Error("title.ts should have no runtime dependencies");
});

const match = transpile("manga-match.ts", (id) => {
  if (id === "@/lib/manga/title") return title;
  if (id === "@/lib/active-profile-id") return { activeProfileId: () => "default" };
  if (id === "@/lib/manga/sync") return {};
  throw new Error(`Unexpected dependency: ${id}`);
});

const stripColorTag = title.stripColorTag as (t: string) => string;
const mangaSearchTitle = title.mangaSearchTitle as (t: string) => string;
const normalizeTitle = match.normalizeTitle as (t: string) => string;
const isConfidentTitleMatch = match.isConfidentTitleMatch as (
  q: string,
  c: string,
  alts?: string[],
) => boolean;

test("bracketed color markers are stripped", () => {
  assert.equal(
    stripColorTag("Surviving the Game as a Barbarian (Color)"),
    "Surviving the Game as a Barbarian",
  );
  assert.equal(stripColorTag("Solo Leveling (Official Colored)"), "Solo Leveling");
  assert.equal(stripColorTag("Solo Leveling [Full Color]"), "Solo Leveling");
  assert.equal(stripColorTag("Solo Leveling (Color Version)"), "Solo Leveling");
  assert.equal(stripColorTag("Solo Leveling (Color, Volume)"), "Solo Leveling");
  assert.equal(stripColorTag("Solo Leveling （Color）"), "Solo Leveling");
  assert.equal(stripColorTag("Solo Leveling (Coloured)"), "Solo Leveling");
  assert.equal(stripColorTag("Solo Leveling (Color) Vol. 1"), "Solo Leveling Vol. 1");
});

test("real uses of the word color are left alone", () => {
  assert.equal(stripColorTag("Color"), "Color");
  assert.equal(stripColorTag("My Color Life"), "My Color Life");
  assert.equal(stripColorTag("The Color of Magic (Novel)"), "The Color of Magic (Novel)");
  assert.equal(stripColorTag("A Colorful Life (Colorful)"), "A Colorful Life (Colorful)");
});

test("normalizeTitle folds the color variant onto the base title", () => {
  assert.equal(normalizeTitle("Solo Leveling (Color)"), normalizeTitle("Solo Leveling"));
  assert.notEqual(normalizeTitle("Solo Leveling"), normalizeTitle("Solo Leveling: Ragnarok"));
});

test("title matching ignores the color tag on either side", () => {
  assert.equal(isConfidentTitleMatch("Solo Leveling (Color)", "Solo Leveling"), true);
  assert.equal(isConfidentTitleMatch("Solo Leveling", "Solo Leveling (Color)"), true);
  assert.equal(isConfidentTitleMatch("Solo Leveling", "Solo Leveling: Ragnarok"), false);
});

test("colored edition qualifiers normalize for RPC and tracker matching", () => {
  const base = "JoJo's Bizarre Adventure: Part 7 Steel Ball Run";
  for (const suffix of [
    "(Digital Colored Comics)",
    "(Official Color)",
    "[Fan Colored]",
    "(Colored Edition)",
    "(Long Strip Official Colored)",
    " - Digital Colored Comics",
    " \u2013 Official Color",
    " \u2014 Fan Colored",
    ": Colored Edition",
    " - Long Strip Official Colored",
    "(Fan Coloured)",
    " - Digital Coloured Comics",
  ]) {
    const variant = base + (suffix.startsWith("(") || suffix.startsWith("[") ? " " : "") + suffix;
    assert.equal(stripColorTag(variant), base, variant);
    assert.equal(normalizeTitle(variant), normalizeTitle(base), variant);
    assert.equal(isConfidentTitleMatch(variant, base), true, variant);
  }
});

test("search queries drop commas and edition tags without changing the stored title", () => {
  assert.equal(
    mangaSearchTitle("JoJo's Bizarre Adventure, Part 9: The JoJoLands - Digital Colored Comics"),
    "JoJo's Bizarre Adventure Part 9: The JoJoLands",
  );
  assert.equal(
    mangaSearchTitle(
      "JoJo\u2019s Bizarre Adventure, Part 9: The JoJoLands - Digital Colored Comics",
    ),
    "JoJo's Bizarre Adventure Part 9: The JoJoLands",
  );
  assert.equal(
    mangaSearchTitle("JoJo's Bizarre Adventure Part 9: The JoJoLands (Color)"),
    "JoJo's Bizarre Adventure Part 9: The JoJoLands",
  );
  assert.equal(mangaSearchTitle("Title, With Comma"), "Title With Comma");
  assert.equal(
    isConfidentTitleMatch(
      "JoJo's Bizarre Adventure, Part 9: The JoJoLands",
      "JoJo's Bizarre Adventure Part 9: The JoJoLands",
    ),
    true,
  );
});

test("edition cleanup preserves actual titles and unrelated qualifiers", () => {
  for (const title of [
    "Digital Colored Comics",
    "My Color Life",
    "The Color of Magic",
    "The Art of Color",
    "A Story - Color",
    "A Story: Color",
    "A Story (Long Strip)",
    "A Story (Official)",
    "A Story (Fan Club)",
    "A Story (Colored by Alice)",
    "A Story - Colored Edition Adventures",
  ])
    assert.equal(stripColorTag(title), title);
});
