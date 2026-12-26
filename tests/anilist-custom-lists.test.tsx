import assert from "node:assert/strict";
import test from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { click, settle } from "./helpers/window-keys.tsx";
import { openHarbor } from "./helpers/harbor-page.tsx";

const { AddToAnilistButton } = await import("@/views/detail/add-to-anilist-button");
const { setSession } = await import("@/lib/anilist/session");

const { setListEntryCustomList } = await import("@/lib/anilist/mutations");

const SIGN_IN = { accessToken: "made-up", createdAt: 0, expiresAt: Date.now() + 3_600_000 };

/**
 * The button of a title that is on the person's AniList, with its menu open. The made-up AniList
 * does as its description says: a title's lists are "a map of booleans", and saving takes the
 * "array of custom list names which should be enabled for this entry".
 */
async function menuOf(lists: Record<string, boolean>) {
  const title = { onList: true, lists: { ...lists } as unknown };
  const account = { title, answers: true, saved: 0 };
  globalThis.fetch = (async (_: string, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body ?? "{}"));
    if (!query) return new Response(null, { status: 404 });
    await new Promise((answer) => setTimeout(answer, 1));
    if (!account.answers) return new Response(null, { status: 503 });
    if (variables.customLists) {
      account.saved += 1;
      title.onList = true;
      const names = Object.keys(lists);
      title.lists = Object.fromEntries(names.map((n) => [n, variables.customLists.includes(n)]));
    }
    const entry = { id: 5, status: "CURRENT", progress: 3, private: false };
    const mediaListEntry = title.onList ? { ...entry, customLists: title.lists } : null;
    const Viewer = { mediaListOptions: { animeList: { customLists: Object.keys(lists) } } };
    const Media = { id: 7, episodes: 12, mediaListEntry };
    return Response.json({ data: { Media, Viewer, SaveMediaListEntry: mediaListEntry } });
  }) as typeof fetch;
  const button = <AddToAnilistButton harborId="anilist:7" title="A title" />;
  const { unmount } = await openHarbor(button, () => {
    setSession({ ...SIGN_IN, userId: 1, userName: "one" });
  });
  await click("Watching");
  const row = (name: string) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
  const ticked = () => Object.keys(lists).filter((name) => row(name).querySelector("svg"));
  return { account, title, row, ticked, unmount };
}

test("a change in flight and one still queued both belong to the original viewer", async (t) => {
  setSession({ ...SIGN_IN, userId: 1, userName: "one" });
  t.after(() => setSession(null));
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const { query } = JSON.parse(String(init.body));
    requests.push(query.includes("mutation") ? "write" : "read");
    setSession({ ...SIGN_IN, userId: 2, userName: "two" });
    const mediaListEntry = { id: 5, status: "CURRENT", progress: 3, customLists: ["Best"] };
    return Response.json({ data: { Media: { episodes: 12, mediaListEntry } } });
  });
  const first = setListEntryCustomList(7, "Later", true);
  const second = setListEntryCustomList(7, "Best", false);
  await Promise.all([assert.rejects(first), assert.rejects(second)]);
  assert.deepEqual(requests, ["read"]);
});

test("the lists that a title is on are ticked", async () => {
  const { ticked, unmount } = await menuOf({ Best: true, Later: false, Rewatch: true });
  try {
    assert.deepEqual(ticked(), ["Best", "Rewatch"]);
  } finally {
    await unmount();
  }
});

test("a title that goes on one more list stays on the others", async () => {
  const { title, ticked, unmount } = await menuOf({ Best: true, Later: false, Rewatch: true });
  try {
    await click("Later");
    assert.deepEqual(title.lists, { Best: true, Later: true, Rewatch: true });
    await click("Best");
    assert.deepEqual(title.lists, { Best: false, Later: true, Rewatch: true });
    assert.deepEqual(ticked(), ["Later", "Rewatch"]);
  } finally {
    await unmount();
  }
});

test("what another device did to the lists meanwhile stays", async () => {
  const { title, unmount } = await menuOf({ Best: false, Later: false, Rewatch: true });
  try {
    title.lists = { Best: true, Later: false, Rewatch: false };
    await click("Later");
    assert.deepEqual(title.lists, { Best: true, Later: true, Rewatch: false });
  } finally {
    await unmount();
  }
});

test("two ticks right after each other both count", async () => {
  const { title, row, ticked, unmount } = await menuOf({ Best: false, Later: false });
  try {
    await act(() => row("Best").click());
    await act(() => row("Later").click());
    await settle(300);
    assert.deepEqual(title.lists, { Best: true, Later: true });
    assert.deepEqual(ticked(), ["Best", "Later"]);
  } finally {
    await unmount();
  }
});

for (const [when, change] of [
  ["AniList does not answer", (a: { answers: boolean }) => (a.answers = false)],
  ["the title has left the list", (_: unknown, t: { onList: boolean }) => (t.onList = false)],
  ["nobody can read its lists", (_: unknown, t: { lists: unknown }) => (t.lists = "a new shape")],
] as const) {
  test(`nothing is sent when ${when}, and the person hears of it`, async () => {
    const { account, title, ticked, unmount } = await menuOf({ Best: true, Later: false });
    try {
      change(account, title);
      await click("Later");
      assert.equal(account.saved, 0);
      assert.deepEqual(ticked(), ["Best"]);
      assert.equal(
        document.querySelector('[role="alert"]')?.textContent,
        "AniList update failed. Try again.",
      );
    } finally {
      await unmount();
    }
  });
}
