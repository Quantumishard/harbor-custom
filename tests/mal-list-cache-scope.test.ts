import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function listsFixture(store: Map<string, string>) {
  const compiled = ts.transpileModule(
    readFileSync(new URL("../src/lib/mal/lists.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  let profile = "first";
  let user: string | null = "FirstUser";
  let pages: unknown[] = [];
  const api: Record<string, any> = {};
  new Function("require", "exports", "localStorage", compiled)(
    (name: string) =>
      ({
        "@/lib/active-profile-id": { activeProfileId: () => profile },
        "./client": { malRequest: async () => pages.shift() },
        "./session": { getSession: () => (user ? { userName: user } : null) },
      })[name],
    api,
    {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  );
  return {
    api,
    use(nextProfile: string, nextUser: string | null) {
      profile = nextProfile;
      user = nextUser;
    },
    serve(title: string) {
      pages = [
        {
          data: [
            {
              node: {
                id: 1,
                title,
                main_picture: null,
                alternative_titles: null,
                num_episodes: 12,
                mean: null,
                media_type: "tv",
                my_list_status: {
                  status: "watching",
                  score: 0,
                  num_episodes_watched: 1,
                  is_rewatching: false,
                  updated_at: "2026-01-01T00:00:00Z",
                },
              },
            },
          ],
          paging: null,
        },
      ];
    },
  };
}

test("a cached MAL list belongs to its profile and account", async () => {
  const store = new Map([["harbor.mal.list.v1", '[{"status":"watching","entries":[]}]']]);
  const f = listsFixture(store);
  assert.equal(f.api.readCachedMalList(), null, "the unscoped list may be another profile's");
  assert.equal(store.has("harbor.mal.list.v1"), false);
  f.serve("First list");
  await f.api.fetchMalList();
  assert.equal(f.api.readCachedMalList()?.[0].entries[0].anime.title, "First list");

  f.use("second", "SecondUser");
  assert.equal(f.api.readCachedMalList(), null, "another profile starts without the first list");
  f.use("second", null);
  assert.equal(f.api.readCachedMalList(), null, "a signed-out profile reads no list");
  f.use("first", "FirstUser");
  assert.equal(f.api.readCachedMalList()?.[0].entries[0].anime.title, "First list");
});
