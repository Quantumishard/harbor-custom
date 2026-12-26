import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { later, settle } from "./helpers/window-keys.tsx";

Object.assign(globalThis, { __APP_VERSION__: "0.0.0", self: window, Image: class {} });
const { createRoot } = await import("react-dom/client");
const { inApp } = await import("./helpers/in-app.tsx");
const { AnimeView } = await import("@/views/anime");

// The list for the top of the page comes from Harbor's own server, once `connected`.
let connected = false;
let asked: string[] = [];
let silent: Promise<void> | null = null;
/** The word in the addresses that `silent` holds. */
let which = "";
globalThis.fetch = async (address) => {
  const url = String(address);
  asked.push(url);
  if (silent && url.includes(which)) await silent;
  if (!connected || !url.includes("/api/hero/anime.json")) throw new TypeError("Failed to fetch");
  return Response.json({
    items: Array.from({ length: 5 }, (_, at) => ({
      id: `kitsu:${900 + at}`,
      name: `Anime ${"ABCDE"[at]}`,
      background: `https://pictures.test/${at}.jpg`,
    })),
  });
};

const top = () => document.querySelector("main .harbor-anime-hero");
const loading = () => document.querySelectorAll("main .harbor-anime-hero .animate-pulse").length;
const said = () => document.querySelector("main [role='alert']")?.textContent ?? "";

async function open(t: TestContext, settings: object = {}) {
  asked = [];
  localStorage.clear();
  for (const place of ["harbor.settings", "harbor.settings.shared"])
    localStorage.setItem(place, JSON.stringify(settings));
  const root = createRoot(document.getElementById("root")!);
  t.after(() => act(() => root.unmount()));
  await act(() => root.render(inApp(wholePage(<AnimeView active />))));
}

test("the top of Anime loads until every list has answered", async (t) => {
  let answer = () => {};
  silent = new Promise((done) => (answer = done));
  t.after(() => {
    answer();
    silent = null;
  });
  await open(t);
  await settle(600);
  assert.equal(said(), "");
  assert.equal(loading() > 0, true);
});

test("the top of Anime waits for Harbor's own list, also when asked again", async (t) => {
  await open(t);
  await later(60);
  assert.match(said(), /Couldn't load anime/);
  let answer = () => {};
  which = "/api/hero/";
  silent = new Promise((done) => (answer = done));
  t.after(() => {
    answer();
    silent = null;
    which = "";
  });
  await act(() => document.querySelector<HTMLElement>("main [role='alert'] button")!.click());
  await later(8);
  assert.equal(said(), "");
  assert.equal(loading() > 0, true);
});

test("the top of Anime does not load for ever when only add-ons may be asked", async (t) => {
  await open(t, { addonOnlyMetadata: true });
  await later(60);
  assert.equal(said(), "");
  assert.equal(top() === null, true);
});

const rows = (order: string[], hidden: string[] = []) => ({
  animeRows: { order, hidden, renamed: {} },
});

test("Anime says that nothing came also to somebody who hid the banner", async (t) => {
  await open(t, rows([], ["section-hero"]));
  await later(60);
  assert.match(said(), /Couldn't load anime/);
  const tune = [...document.querySelectorAll("main button")].filter((button) =>
    button.textContent!.includes("Tune"),
  );
  assert.equal(tune.length, 1, "one way to the filters, not two");
});

test("picks that were moved out of the banner leave no loading boxes when none come", async (t) => {
  let answer = () => {};
  silent = new Promise((done) => (answer = done));
  t.after(() => {
    answer();
    silent = null;
  });
  // The servers that failed before may be asked again.
  await later(3_600, 60);
  window.dispatchEvent(new window.Event("online"));
  await open(t, rows(["anilistTrending", "topPicks"]));
  const picks = () => document.querySelector('main [data-scroll-anchor="row:topPicks"]');
  assert.equal(!!picks(), true, "they load at first");
  answer();
  await later(60);
  assert.equal(!!picks(), false);
});

test("Anime says that nothing came, and tries again when asked or back online", async (t) => {
  await open(t);
  await later(60);
  assert.match(said(), /Couldn't load anime/);
  assert.equal(top() === null, true);

  asked = [];
  await act(() => document.querySelector<HTMLElement>("main [role='alert'] button")!.click());
  assert.equal(said(), "");
  assert.equal(loading() > 0, true);
  await later(60);
  for (const server of ["api/hero/anime.json", "graphql.anilist.co", "jikan"])
    assert.equal(
      asked.some((url) => url.includes(server)),
      true,
      server,
    );
  assert.match(said(), /Couldn't load anime/);

  connected = true;
  await act(() => void window.dispatchEvent(new window.Event("online")));
  await later(20);
  assert.equal(said(), "");
  assert.equal(loading(), 0);
  assert.match(top()!.textContent!, /Anime [A-E]/);
});

test("the picks beside the top of Anime load until they are chosen", async (t) => {
  let answer = () => {};
  silent = new Promise((done) => (answer = done));
  t.after(() => {
    answer();
    silent = null;
  });
  // The list for the top is kept from the last visit. The other servers may be asked again.
  await later(3_600, 60);
  window.dispatchEvent(new window.Event("online"));
  await open(t);
  await settle(600);
  assert.match(top()!.textContent!, /Anime [A-E]/);
  assert.equal(loading() > 0, true);
});
