import assert from "node:assert/strict";
import test from "node:test";
import { useState } from "react";
import { later, settle } from "./helpers/window-keys.tsx";
import { said } from "./helpers/harbor-page.tsx";
import { signedIn } from "./helpers/addon-accounts";
import { nuvioFamily } from "./helpers/nuvio-family.ts";
import { act, renderElement } from "./helpers/picker-dom.tsx";
import { stremioLibrary } from "./helpers/stremio-library.ts";

/** Sound that nobody hears: jsdom has none. */
const silence: unknown = new Proxy(function () {}, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : silence),
  set: () => true,
  apply: () => silence,
  construct: () => silence as object,
});
Object.assign(window, { AudioContext: silence });
const { MutationObserver } = window as unknown as typeof globalThis;
Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, MutationObserver });
Object.defineProperty(navigator, "onLine", { value: true });

const { BpTvApp } = await import("@/views/big-picture/bp-tv-app");
const { emitListToast } = await import("@/components/lists/list-toast");
const { userAddonsMissing } = await import("@/lib/addons");
const { dismissCw } = await import("@/lib/cw-dismiss");
const { markMovieWatched } = await import("@/lib/mark-watched");
const { markWatchedInNuvio, readCachedWatchedItems } = await import("@/lib/nuvio/nuvio-sync");
const { rate } = await import("@/lib/ratings/actions");
const { applyAuthResult, authToken, reloadSession } = await import("@/lib/theme-auth");
const { watchlistHas } = await import("@/lib/watchlist");

/** Harbor starts on a television that holds what is stored now. */
async function television(t: test.TestContext) {
  const held = { ...localStorage };
  function Television() {
    useState(() => Object.assign(localStorage, held));
    return <BpTvApp />;
  }
  const { unmount } = await renderElement(<Television />);
  t.after(unmount);
  await settle(200);
}

/** The answers of one address, where the test wants others. */
function instead(at: string, answer: (init?: RequestInit) => Response | null) {
  const others = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    (String(input).endsWith(at) && answer(init)) || others(input, init)) as typeof fetch;
}
const busy = () => new Response("", { status: 503 });

/** The same person is signed in to a Harbor account too, with a token of `hours` ago. */
function inHarbor(hours = 0) {
  const user = { id: "me", username: "me", handle: "me" };
  applyAuthResult({ token: "old", refresh: "made-up", user } as never);
  const key = Object.keys(localStorage).find((name) => name.startsWith("harbor.theme-session."))!;
  const refreshedAt = Date.now() - hours * 3_600_000;
  const held = JSON.parse(localStorage.getItem(key)!);
  localStorage.setItem(key, JSON.stringify({ ...held, refreshedAt }));
  reloadSession(true);
}

test("a film that the Nuvio account did not take at first gets there", async (t) => {
  const family = nuvioFamily();
  await television(t);
  family.answers = () => false;
  await act(() => markWatchedInNuvio(1, "tt1"));
  family.answers = () => true;
  await later(5);
  assert.deepEqual(family.of(1).watched, ["tt1"]);
});

test("what somebody watches elsewhere shows up", async (t) => {
  const family = nuvioFamily();
  await television(t);
  await later(30);
  family.tick(1, "tt2", 0);
  await later(60);
  assert.deepEqual(
    readCachedWatchedItems(1).map((item) => item.content_id),
    ["tt2"],
  );
});

test("the add-ons of an account that did not answer are asked for again", async (t) => {
  signedIn("a");
  let answers = false;
  instead("/addonCollectionGet", () => (answers ? null : busy()));
  await television(t);
  assert.ok(userAddonsMissing());
  answers = true;
  await later(70);
  assert.ok(!userAddonsMissing());
});

test("a series that is taken off Continue watching without a connection stays off it", async (t) => {
  const _mtime = "2026-01-01T00:00:00.000Z";
  const state = { timeOffset: 60_000, duration: 600_000, video_id: "tt3:1:2" };
  const show = { _id: "tt3", type: "series", removed: false, temp: false, _mtime, state };
  const library = stremioLibrary(show);
  await television(t);
  library.answers = false;
  await act(async () => void (await dismissCw(show as never, "made-up", { acknowledged: true })));
  library.answers = true;
  await later(70);
  assert.equal(library.items.get("tt3")?.state.timeOffset, 0);
});

test("a film that is ticked while Stremio is silent gets into the account", async (t) => {
  const library = stremioLibrary();
  await television(t);
  library.answers = false;
  await act(async () => void (await markMovieWatched({ id: "tt8", type: "movie", name: "Eight" })));
  assert.equal(library.items.size, 0);
  library.answers = true;
  await later(70);
  assert.equal(library.items.get("tt8")?.state.flaggedWatched, 1);
});

test("what the account has on its watchlist counts as saved", async (t) => {
  const _mtime = "2026-01-01T00:00:00.000Z";
  stremioLibrary({ _id: "tt5", type: "movie", removed: false, temp: false, _mtime, state: {} });
  await television(t);
  assert.ok(watchlistHas("tt5"));
});

test("the sign-in to the Harbor account stays fresh", async (t) => {
  signedIn();
  inHarbor(7);
  instead("/token/refresh", () => Response.json({ token: "new", refresh: "made-up too" }));
  await television(t);
  await later(3);
  assert.equal(authToken(), "new");
});

test("a rating that the Harbor account did not take is sent at the next start", async (t) => {
  signedIn();
  inHarbor();
  const held: number[] = [];
  let answers = false;
  instead("/ratings/me", () => Response.json({ ratings: [] }));
  instead("/social/ratings", (init) => {
    if (!answers) return busy();
    held.push(JSON.parse(String(init!.body)).score);
    return Response.json({ itemKey: "tt1", score: 9, at: new Date().toISOString() });
  });
  const title = { itemKey: "tt1", mediaType: "movie" as const, title: "One" };
  await assert.rejects(rate(title, 9, { review: "Too short." }));
  answers = true;
  await television(t);
  await later(3);
  assert.deepEqual(held, [9]);
});

test("a television shows what Harbor has to say", async (t) => {
  nuvioFamily();
  await television(t);
  await act(() => emitListToast("Could not save.", "error"));
  assert.equal(said(), "Could not save.");
});
