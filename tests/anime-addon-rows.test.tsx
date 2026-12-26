import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage, type DomPage } from "./helpers/module-dom.ts";

type Catalog = { type: string; id: string; name: string };
type Addon = { catalogs: Catalog[] };

const addon = (...names: string[]): Addon => ({
  catalogs: names.map((name) => ({ type: "movie", id: name, name })),
});

/** A page with the anime rows of the add-ons that `installed` gives, read without an account. */
async function animePage(
  page: DomPage,
  installed: () => Promise<Addon[]>,
  person: () => string = () => "first",
) {
  const { useAnimeAddonRows } = evaluateModule("src/views/anime/use-anime-addon-rows.ts", {
    "@/lib/active-profile-id": { activeScopedProfileId: () => person() },
    "@/lib/addon-store": evaluateModule("src/lib/addon-store.ts", quietImports({})),
    "@/lib/addons-anime-filter": evaluateModule("src/lib/addons-anime-filter.ts", {
      "@/lib/addons": {
        gatherCatalogAddons: installed,
        contentCatalogs: ({ catalogs }: Addon) => catalogs,
        fetchCatalogRow: async (_: Addon, { id, name }: Catalog) => ({
          value: { key: id, name, metas: [{ id: name }] },
        }),
        dedupeAddonRows: (rows: unknown[], cap: number) => rows.slice(0, cap),
      },
      "@/lib/run-lanes": evaluateModule("src/lib/run-lanes.ts", {}),
      "@/views/anime/anime-rows": {
        isAnimeRow: ({ name, metas }: { name: string; metas: Array<{ id: string }> }) =>
          /anime/i.test(name) || metas.some(({ id }) => id.startsWith("kitsu")),
      },
    }),
  });
  const Rows = () => (
    <ul>
      {useAnimeAddonRows(null).map((row: { key: string; name: string }) => (
        <li key={row.key}>{row.name}</li>
      ))}
    </ul>
  );
  const idle: Array<() => void> = [];
  Object.assign(page.window, {
    requestIdleCallback: (work: () => void) => idle.push(work),
    cancelIdleCallback: (handle: number) => delete idle[handle - 1],
  });
  await page.render(<Rows />);
  const send = (event: string) => void page.window.dispatchEvent(new page.window.Event(event));
  return {
    whenIdle: () => page.act(() => idle.splice(0).forEach((work) => work())),
    whenIdleBefore: (event: string) =>
      page.act(() => {
        idle.splice(0).forEach((work) => work());
        send(event);
      }),
    rows: () => [...page.document.querySelectorAll("li")].map((li) => li.textContent),
    say: (event: string) => page.act(() => send(event)),
  };
}

test("an anime row behind many other rows is shown, also without an account", async () => {
  await withDomPage(async (page) => {
    const films = Array.from({ length: 40 }, (_, i) => `Films ${i}`);
    const { rows } = await animePage(page, async () => [addon(...films, "Anime this season")]);
    assert.deepEqual(rows(), ["Anime this season"]);
  });
});

for (const event of ["harbor:addons-changed", "harbor:active-profile-changed"])
  test(`the anime rows of the add-ons are read again after ${event}`, async () => {
    await withDomPage(async (page) => {
      let installed = [addon("Anime of the first")];
      const { rows, say } = await animePage(page, async () => installed);
      assert.deepEqual(rows(), ["Anime of the first"]);
      installed = [addon("Anime of the second")];
      await say(event);
      assert.deepEqual(rows(), ["Anime of the second"]);
    });
  });

test("the anime rows stay while the add-ons are read again, and change in one go", async () => {
  await withDomPage(async (page) => {
    let installed = [addon("Anime this season", "kitsu favourites", "Films")];
    const { rows, say, whenIdle } = await animePage(page, async () => installed);
    assert.deepEqual(rows(), ["Anime this season"]);
    await whenIdle();
    const both = ["Anime this season", "kitsu favourites"];
    assert.deepEqual(rows(), both);
    installed = [...installed, addon("Anime of a new add-on")];
    await say("harbor:addons-changed");
    assert.deepEqual(rows(), both);
    await whenIdle();
    assert.deepEqual(rows(), ["Anime this season", "Anime of a new add-on", "kitsu favourites"]);
    installed = [addon("Films")];
    await say("harbor:addons-changed");
    await whenIdle();
    assert.deepEqual(rows(), []);
  });
});

test("the anime rows stay when the add-ons cannot be read again", async () => {
  await withDomPage(async (page) => {
    let read = async () => [addon("Anime this season")];
    const { rows, say } = await animePage(page, () => read());
    read = () => Promise.reject(new Error("no answer"));
    await say("harbor:addons-changed");
    assert.deepEqual(rows(), ["Anime this season"]);
  });
});

test("the anime rows of one person are gone as soon as another one opens", async () => {
  await withDomPage(async (page) => {
    let person = "first";
    let answer: (addons: Addon[]) => void = () => {};
    const { rows, whenIdleBefore } = await animePage(
      page,
      () => new Promise((resolve) => void (answer = resolve)),
      () => person,
    );
    await page.act(() => answer([addon("Anime of the first", "kitsu of the first")]));
    assert.deepEqual(rows(), ["Anime of the first"]);
    person = "second";
    await whenIdleBefore("harbor:active-profile-changed");
    assert.deepEqual(rows(), []);
    await page.act(() => answer([addon("Anime of the second", "kitsu favourites")]));
    assert.deepEqual(rows(), ["Anime of the second"], "at once, the hidden ones follow");
  });
});

test("a late answer about the add-ons of before changes nothing", async () => {
  await withDomPage(async (page) => {
    const answers: Array<(addons: Addon[]) => void> = [];
    const { rows, say } = await animePage(
      page,
      () => new Promise((resolve) => void answers.push(resolve)),
    );
    await say("harbor:active-profile-changed");
    await page.act(() => answers[1]([addon("Anime of the second")]));
    await page.act(() => answers[0]([addon("Anime of the first")]));
    assert.deepEqual(rows(), ["Anime of the second"]);
  });
});
