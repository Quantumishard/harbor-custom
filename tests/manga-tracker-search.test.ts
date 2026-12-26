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

const COMMA_TITLE = "JoJo's Bizarre Adventure, Part 9: The JoJoLands";
const CLEAN_TITLE = "JoJo's Bizarre Adventure Part 9: The JoJoLands";

test("AniList search retries without commas when the first query has no confident hit", async () => {
  const queries: string[] = [];
  const mod = transpile("manga/tracking-anilist.ts", (id) => {
    if (id === "@/lib/anilist/client")
      return {
        anilistRequest: async (_query: string, vars: { q: string }) => {
          queries.push(vars.q);
          if (vars.q.includes(",")) return { Page: { media: [] } };
          return {
            Page: {
              media: [
                {
                  id: 9,
                  idMal: null,
                  title: { romaji: CLEAN_TITLE, english: null },
                  synonyms: null,
                  coverImage: { medium: null, large: null },
                  chapters: null,
                  format: null,
                  countryOfOrigin: null,
                  averageScore: null,
                  startDate: { year: null, month: null, day: null },
                },
              ],
            },
          };
        },
      };
    if (id === "@/lib/anilist/session")
      return { getSession: () => null, isAuthenticated: () => false };
    if (id === "@/lib/manga-match") return match;
    if (id === "@/lib/manga/title") return title;
    throw new Error(`Unexpected dependency: ${id}`);
  });
  const sourceTitle =
    "JoJo\u2019s Bizarre Adventure, Part 9: The JoJoLands - Digital Colored Comics";
  const hits = await mod.searchAnilistMangaEntries(sourceTitle);
  assert.deepEqual(queries, ["JoJo\u2019s Bizarre Adventure, Part 9: The JoJoLands", CLEAN_TITLE]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, "9");
});

test("MAL search retries without commas when the first query has no confident hit", async () => {
  const paths: string[] = [];
  const mod = transpile("manga/tracking-mal.ts", (id) => {
    if (id === "@/lib/mal/client")
      return {
        malRequest: async (path: string) => {
          paths.push(path);
          if (path.includes("%2C")) return { data: [] };
          return {
            data: [
              {
                node: {
                  id: 9,
                  title: CLEAN_TITLE,
                  title_english: null,
                  main_picture: null,
                  num_chapters: null,
                  media_type: "manga",
                  mean: null,
                  start_date: null,
                },
              },
            ],
          };
        },
      };
    if (id === "@/lib/mal/session") return { getSession: () => null, isAuthenticated: () => false };
    if (id === "@/lib/manga-match") return match;
    if (id === "@/lib/manga/title") return title;
    throw new Error(`Unexpected dependency: ${id}`);
  });
  const hits = await mod.searchMalMangaEntries(COMMA_TITLE);
  assert.equal(paths.length, 2);
  assert.ok(paths[0].includes("q=JoJo's%20Bizarre%20Adventure%2C%20Part%209"));
  assert.ok(paths[1].includes("q=JoJo's%20Bizarre%20Adventure%20Part%209"));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, "9");
});
