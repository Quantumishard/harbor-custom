import assert from "node:assert/strict";
import test from "node:test";
import { later, settle } from "./helpers/window-keys.tsx";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { signedIn, url } from "./helpers/addon-accounts";
import { act } from "./helpers/picker-dom.tsx";

const { Home } = await import("@/views/home");

const films = (row: string) =>
  Response.json({
    metas: Array.from({ length: 12 }, (_, i) => ({ id: `tt${row}${i}`, type: "movie", name: "" })),
  });
const ADDONS = ["one", "two", "three"];
const addon = (id: string) => ({
  id,
  name: id,
  types: ["movie"],
  resources: ["catalog"],
  catalogs: [{ type: "movie", id, name: `Row ${id}` }],
});

let homes = 0;

/** Home for somebody with three add-ons; `asleep` says which list is not answered. */
async function home(
  t: test.TestContext,
  asleep: (list: string) => boolean,
  {
    settings = {},
    addons = ADDONS,
    hold = null,
  }: { settings?: object; addons?: string[]; hold?: (() => Promise<void>) | null } = {},
) {
  const family = { asleep, asked: [] as string[], hold, empty: "" };
  // Rows are kept by their address: nobody gets those of the test before.
  homes += 1;
  const view = await openHarbor(wholePage(<Home active />), () => {
    signedIn().list = addons.map((id) => ({
      transportUrl: url(`${id}-${homes}`),
      manifest: addon(id),
    })) as never;
    for (const place of ["harbor.settings", "harbor.settings.shared"])
      localStorage.setItem(place, JSON.stringify(settings));
    const others = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      const [, list] = /\/catalog\/(.+)\.json$/.exec(String(input)) ?? [];
      if (!list) return others(input, init);
      family.asked.push(list);
      await family.hold?.();
      if (family.empty === list) return Response.json({ metas: [] });
      return family.asleep(list) ? new Response("", { status: 503 }) : films(list);
    }) as typeof fetch;
  });
  t.after(view.unmount);
  await settle(600);
  return Object.assign(family, {
    unmount: view.unmount,
    /** The rows on the page, from top to bottom. */
    rows: () =>
      [...document.querySelectorAll("h2, h3")]
        .map((heading) => heading.textContent!.replace(/^Top 10 |See all$/g, ""))
        .filter((name) => /^(Row|Horror|Romance|Adventure)/.test(name)),
  });
}

const WHOLE = ["Horror", "Romance", "Adventure", "Row one", "Row two", "Row three"];
const without = (missing: string) => WHOLE.filter((row) => row !== missing);
const ONLY_ADDONS = { homeMode: "classic" };

test("the row of an add-on that slept at the start takes its place later", async (t) => {
  const page = await home(t, (list) => list === "movie/two");
  assert.deepEqual(page.rows(), without("Row two"));
  page.asleep = () => false;
  page.asked.length = 0;
  await later(65);
  assert.deepEqual(page.rows(), WHOLE);
  assert.deepEqual(page.asked, ["movie/two"]);
});

test("so does a row that Harbor makes itself", async (t) => {
  const page = await home(t, (list) => list === "movie/top/genre=Romance");
  assert.deepEqual(page.rows(), without("Romance"));
  page.asked.length = 0;
  page.asleep = () => false;
  await later(65);
  assert.deepEqual(page.rows(), WHOLE);
  assert.deepEqual(page.asked, ["movie/top/genre=Romance"]);
});

test("a row that answers empty twice is left alone while another keeps failing", async (t) => {
  const missing = "movie/top/genre=Horror";
  const empty = "movie/top/genre=Romance";
  const page = await home(t, (list) => list === missing || list === empty);
  page.empty = empty;
  page.asked.length = 0;
  await later(1_800, 10);
  assert.equal(page.asked.filter((list) => list === empty).length, 2);
  assert.equal(page.asked.filter((list) => list === missing).length, 3);
  assert.deepEqual(new Set(page.asked), new Set([empty, missing]));
});

test("and a row of a Home that has nothing but add-ons", async (t) => {
  const page = await home(t, (list) => list === "movie/one", { settings: ONLY_ADDONS });
  assert.deepEqual(page.rows(), ["Row two", "Row three"]);
  page.asleep = () => false;
  await later(65);
  assert.deepEqual(page.rows(), ["Row one", "Row two", "Row three"]);
});

test("what somebody has scrolled in stays when another row comes later", async (t) => {
  const page = await home(t, (list) => list === "movie/two");
  const strip = [...document.querySelectorAll("[data-row-near]")]
    .find((row) => row.textContent!.includes("Row three"))!
    .querySelector("[data-row-poster-cards]")!;
  // Only a strip that has a width can be scrolled to its end.
  Object.defineProperty(strip, "clientWidth", { value: 1_000, configurable: true });
  strip.dispatchEvent(new window.Event("scroll"));
  await settle(200);
  Reflect.deleteProperty(strip, "clientWidth");
  assert.equal(strip.children.length, 24);
  page.asleep = () => false;
  await later(65);
  assert.deepEqual(page.rows(), WHOLE);
  assert.equal(strip.children.length, 24);
});

test("what is on Home stays in its place when it does not answer later", async (t) => {
  const page = await home(t, (list) => ["movie/top/genre=Romance", "movie/one"].includes(list));
  page.asleep = (list) => list !== "movie/one";
  await later(65);
  assert.deepEqual(page.rows(), without("Romance"));
});

test("the rows of Harbor are back within seconds when all of them slept", async (t) => {
  const page = await home(t, (list) => list.includes("top"));
  assert.deepEqual(page.rows(), ["Row one", "Row two", "Row three"]);
  page.asleep = () => false;
  await later(12);
  assert.deepEqual(page.rows(), WHOLE);
});

const empty: [string, Parameters<typeof home>[2], string[]][] = [
  ["a Home", {}, WHOLE],
  ["a Home without add-ons", { addons: [] }, WHOLE.slice(0, 3)],
  ["a Home that has nothing but add-ons", { settings: ONLY_ADDONS }, WHOLE.slice(3)],
];
for (const [which, who, rows] of empty)
  test(`${which} that got no answer at all fills itself later`, async (t) => {
    const page = await home(t, () => true, who);
    await later(30);
    assert.deepEqual(page.rows(), []);
    page.asleep = () => false;
    await later(65);
    assert.deepEqual(page.rows(), rows);
  });

const said = () => document.querySelector("main [role='alert']")?.textContent ?? "";
const boxes = () => document.querySelectorAll("main .harbor-skel").length;
const press = () =>
  act(async () => document.querySelector<HTMLElement>("main [role='alert'] button")!.click());

for (const [which, who, rows] of empty)
  test(`${which} that got no answer says so, and keeps saying it while it tries again`, async (t) => {
    const page = await home(t, () => true, who);
    assert.match(said(), /Couldn't load your catalogs/);
    assert.equal(boxes(), 0);
    for (let i = 0; i < 30; i += 1) {
      await later(1);
      assert.match(said(), /Couldn't load your catalogs/);
      assert.equal(boxes(), 0);
    }
    page.asleep = () => false;
    await later(65);
    assert.deepEqual(page.rows(), rows);
    assert.equal(said(), "");
  });

test("Home loads until the lists have answered, also when asked to try again", async (t) => {
  let answer = () => {};
  const silent = () => {
    const answered = new Promise<void>((done) => (answer = done));
    return () => answered;
  };
  const page = await home(t, () => true, { hold: silent() });
  t.after(() => answer());
  assert.equal(said(), "");
  assert.equal(boxes() > 0, true);
  answer();
  await settle(600);
  assert.match(said(), /Couldn't load/);
  page.hold = silent();
  await press();
  assert.equal(said(), "");
  assert.equal(boxes() > 0, true);
  answer();
  await settle(600);
  assert.match(said(), /Couldn't load/);
});

test("what Home says stays while it asks again by itself", async (t) => {
  let answer = () => {};
  t.after(() => answer());
  const page = await home(t, () => true);
  const online = async () => void window.dispatchEvent(new window.Event("online"));
  for (const byItself of [() => later(40), online]) {
    page.asked.length = 0;
    const answered = new Promise<void>((done) => (answer = done));
    page.hold = () => answered;
    await byItself();
    await settle(600);
    assert.equal(page.asked.length > 0, true);
    assert.match(said(), /Couldn't load/);
    assert.equal(boxes(), 0);
    page.hold = null;
    answer();
    await settle(600);
  }
});

test("Home asks once more, not twice, when asked to and when the PC is back online", async (t) => {
  const page = await home(t, () => true);
  // An add-on that has slept that long is left alone for a while.
  const own = () => page.asked.filter((list) => list.includes("/top")).toSorted();
  const once = own();
  assert.equal(once.length, 17);
  assert.equal(new Set(once).size, 17);
  await later(1_800, 10);
  for (const again of [press, async () => void window.dispatchEvent(new window.Event("online"))]) {
    page.asked.length = 0;
    await again();
    await settle(600);
    assert.deepEqual(own(), once);
  }
});

test("Home loads anew for another list of add-ons, and does not stand there empty", async (t) => {
  let answer = () => {};
  const page = await home(t, () => true);
  await later(40);
  assert.match(said(), /Couldn't load/);
  const answered = new Promise<void>((done) => (answer = done));
  t.after(() => answer());
  page.hold = () => answered;
  await act(() => window.dispatchEvent(new window.CustomEvent("harbor:addons-changed")));
  await settle(600);
  assert.equal(said(), "");
  assert.equal(boxes() > 0, true);
});

test("Home blames no server when nothing is chosen for it", async (t) => {
  await home(t, () => true, { settings: ONLY_ADDONS, addons: [] });
  assert.equal(said(), "");
  assert.equal(boxes(), 0);
});

test("Home blames no server when only add-ons may be asked", async (t) => {
  await home(t, () => true, { settings: { addonOnlyMetadata: true } });
  assert.equal(said(), "");
  assert.equal(boxes(), 0);
});

const whole: [string, object, string[]][] = [
  ["a whole Home", {}, WHOLE],
  ["one without the lists of Harbor", { addonOnlyMetadata: true }, WHOLE.slice(3)],
];
for (const [which, settings, rows] of whole)
  test(`${which} asks for nothing more`, async (t) => {
    const page = await home(t, () => false, { settings });
    assert.deepEqual(page.rows(), rows);
    page.asked.length = 0;
    await later(1_800, 10);
    assert.deepEqual(page.asked, []);
  });

test("a Home that never gets an answer stops asking", async (t) => {
  const page = await home(t, () => true);
  await later(3_600, 5);
  assert.equal(page.asked.filter((list) => list === "movie/one").length, 5);
  page.asked.length = 0;
  await later(3_600, 10);
  assert.deepEqual(page.asked, []);
});

test("an add-on that never answers is asked three more times", async (t) => {
  const page = await home(t, (list) => list === "movie/two");
  page.asked.length = 0;
  await later(3_600, 10);
  assert.equal(page.asked.filter((list) => list === "movie/two").length, 3);
});

test("closing Home during a catalog retry prevents the next add-on request", async (t) => {
  const catalog = "movie/top/genre=Romance";
  const page = await home(t, (list) => list === catalog || list === "movie/two");
  let answer!: () => void;
  const pending = new Promise<void>((resolve) => (answer = resolve));
  page.hold = () => pending;
  page.asked.length = 0;
  await later(61);
  assert.deepEqual(page.asked, [catalog]);
  await page.unmount();
  answer();
  await settle(600);
  assert.deepEqual(page.asked, [catalog]);
});

test("a Home that was closed asks for nothing more", async (t) => {
  const page = await home(t, (list) => list === "movie/two");
  await page.unmount();
  page.asked.length = 0;
  await later(120);
  assert.deepEqual(page.asked, []);
});
