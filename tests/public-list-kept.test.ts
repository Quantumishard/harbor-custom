import assert from "node:assert/strict";
import test from "node:test";
import "./helpers/addon-accounts";
import { hookHarness } from "./helpers/hook-harness";
import * as featured from "../src/lib/social/featured-lists.ts";
import * as lists from "../src/lib/custom-lists.ts";
import * as author from "../src/lib/theme-auth.ts";

type Item = { id: string; name: string; type: "movie"; poster: string };
type Public = { id: string; name: string; description?: string; items: Item[] };

const film = (id: string): Item => ({ id, name: `Film ${id}`, type: "movie", poster: "" });
const films = (...ids: string[]) => ids.map(film);
const PUBLIC: Public = { id: "srv1", name: "Best of", description: "", items: films("a", "b") };

const signIn = (handle: string) =>
  author.applyAuthResult({
    token: "t",
    refresh: "r",
    user: { id: handle, username: handle, handle },
  });

/** Somebody signed in to a Harbor account whose public profile shows `shown`. */
function account(...shown: Public[]) {
  localStorage.clear();
  localStorage.setItem("harbor.featured.postermigrated.v1", "1");
  signIn("a");
  const state = { lists: structuredClone(shown), saves: 0 };
  globalThis.fetch = (async (_input: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      state.saves += 1;
      const { featuredLists } = JSON.parse(String(init.body)) as { featuredLists: Public[] };
      state.lists = featuredLists.map((l, i) => ({ ...l, id: l.id || `new${i}` }));
    }
    return Response.json({ featuredLists: state.lists });
  }) as typeof fetch;
  return state;
}

/** Harbor running on one PC with its own lists; `later` lets the wait after a change pass. */
async function harborOn(...own: Public[]) {
  localStorage.setItem(
    "harbor.customlists.v1",
    JSON.stringify(own.map((l) => ({ ...l, createdAt: 1, updatedAt: 1 }))),
  );
  let waiting: (() => void) | null = null;
  const window = {
    setTimeout: (run: () => void) => ((waiting = run), 1),
    clearTimeout: () => (waiting = null),
  };
  const modules: Record<string, unknown> = {
    "@/lib/theme-auth": author,
    "@/lib/custom-lists": lists,
    "./featured-lists": featured,
  };
  const links = await import("../src/lib/social/featured-links.ts").catch(() => null);
  if (links) modules["./featured-links"] = links;
  const hook = hookHarness("src/lib/social/use-featured-sync.ts", "useFeaturedListsSync", modules, {
    window,
  });
  const settle = async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((done) => setImmediate(done));
  };
  hook.render();
  await settle();
  return {
    settle,
    later: async () => {
      waiting?.();
      waiting = null;
      await settle();
    },
    close: () => hook.unmount(),
  };
}

const add = (list: string, id: string) => lists.addToList(list, film(id));
const shownIds = (state: ReturnType<typeof account>) =>
  state.lists.map((l) => l.items.map((i) => i.id).join(""));

test("a public list follows the list on this PC that it was made from", async () => {
  const state = account(PUBLIC);
  const pc = await harborOn({ ...PUBLIC, id: "mine" });
  add("mine", "c");
  await pc.later();
  add("mine", "d");
  await pc.later();
  pc.close();
  assert.equal(state.lists[0].id, "srv1");
  assert.deepEqual([...shownIds(state)[0]].sort(), ["a", "b", "c", "d"]);
});

test("a public list goes on following after somebody else was signed in", async () => {
  const state = account(PUBLIC);
  const pc = await harborOn({ ...PUBLIC, id: "mine" });
  // Not published yet, so the two are not equal when the other one signs in.
  add("mine", "c");
  for (const [who, theirs] of [
    ["b", [{ ...PUBLIC, id: "srv9", name: "Theirs" }]],
    ["a", [PUBLIC]],
  ] as const) {
    state.lists = structuredClone([...theirs]);
    signIn(who);
    await pc.settle();
  }
  add("mine", "d");
  await pc.later();
  pc.close();
  assert.deepEqual([...shownIds(state)[0]].sort(), ["a", "b", "c", "d"]);
});

test("the links that are kept do not grow without an end", async () => {
  const { linkEqualLists, followedList } = await import("../src/lib/social/featured-links.ts");
  account();
  const own = { ...PUBLIC, id: "mine" };
  const shown = (id: string) => [{ ...PUBLIC, id }] as never[];
  linkEqualLists(shown("in use"), [own] as never[]);
  const changed = [{ ...own, items: films("a") }] as never[];
  for (let i = 0; i < 200; i += 1) {
    linkEqualLists(shown(`srv${i}`), [own] as never[]);
    linkEqualLists(shown("in use"), changed);
  }
  assert.ok(
    Object.keys(JSON.parse(localStorage.getItem("harbor.featured.links.v1")!)).length < 100,
  );
  assert.ok(followedList(shown("in use")[0], changed), "the one in use stays");
  assert.ok(followedList(shown("srv199")[0], [own] as never[]), "a new one is taken");
});

for (const [what, items] of [
  ["other titles", films("x")],
  ["as many other titles", films("x", "y")],
  ["more titles", films("a", "b", "c")],
] as const) {
  test(`a list of the same name with ${what} does not replace the public one`, async () => {
    const state = account(PUBLIC);
    const pc = await harborOn({ ...PUBLIC, id: "other", items: [...items] });
    add("other", "z");
    await pc.later();
    pc.close();
    assert.deepEqual(shownIds(state), ["ab"]);
    assert.equal(state.saves, 0);
  });
}

test("of two lists with the same name only the one it was made from is followed", async () => {
  const state = account(PUBLIC);
  const pc = await harborOn(
    { ...PUBLIC, id: "other", items: films("x") },
    { ...PUBLIC, id: "mine" },
  );
  add("other", "y");
  await pc.later();
  assert.deepEqual(shownIds(state), ["ab"]);
  add("mine", "c");
  await pc.later();
  pc.close();
  assert.deepEqual([...shownIds(state)[0]].sort(), ["a", "b", "c"]);
});

test("an older copy on this PC does not replace what a second PC published since", async () => {
  const state = account(PUBLIC);
  const pc = await harborOn({ ...PUBLIC, id: "mine" });
  state.lists[0].items = films("a", "b", "c", "d");
  add("mine", "z");
  await pc.later();
  pc.close();
  assert.deepEqual(shownIds(state), ["abcd"]);
});

test("a list that is picked for the profile again follows this PC from then on", async () => {
  const state = account(PUBLIC);
  const pc = await harborOn({ ...PUBLIC, id: "other", items: films("x") });
  const picked = featured.readLocalLists();
  const { linkSavedLists } = await import("../src/lib/social/featured-links.ts");
  linkSavedLists(
    await featured.saveFeaturedLists(
      featured.buildFeaturedPayload(picked, state.lists as never),
      true,
    ),
    picked,
  );
  add("other", "y");
  await pc.later();
  pc.close();
  assert.deepEqual([...shownIds(state)[0]].sort(), ["x", "y"]);
});
