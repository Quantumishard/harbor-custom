import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { CustomTheme } from "../src/lib/custom-themes.ts";
import {
  freshStorage,
  idb,
  local,
  settle,
  startAgain,
  storage,
} from "./helpers/troubled-storage.ts";

// Self-made themes live in IndexedDB, with localStorage as the place for when it is out of reach.
// Whatever goes wrong there, a theme somebody made must still be stored afterwards.

const KEY = "harbor.custom-themes.v1";
const TOKENS =
  "canvas surface elevated raised ink ink-muted ink-subtle edge edge-soft accent accent-soft danger";
const theme = (id: string, name = id) =>
  ({
    id: `user:${id}`,
    name,
    blurb: "",
    swatch: ["#000000", "#111111", "#222222"],
    tokens: Object.fromEntries(TOKENS.split(" ").map((token) => [`--color-${token}`, "#000000"])),
  }) as unknown as CustomTheme;

type Themes = typeof import("../src/lib/custom-themes.ts");
/** Harbor started again: fresh modules, the same storage. */
async function start(meanwhile?: (themes: Themes) => void): Promise<Themes> {
  const themes = await startAgain<Themes>("custom-themes.ts", /custom-themes|theme-storage/);
  meanwhile?.(themes);
  await themes.hydrateCustomThemes();
  await settle();
  return themes;
}
const names = (list: CustomTheme[]) => list.map((entry) => entry.name).sort();
const afterRestart = async () => names((await start()).getCustomThemes());

beforeEach(() => {
  freshStorage();
  idb.set("custom-themes", JSON.stringify([theme("mine"), theme("second")]));
});

for (const kind of ["read", "open"] as const) {
  test(`themes stay when the storage cannot be read at the start (${kind})`, async () => {
    storage.trouble = kind;
    await start();
    storage.trouble = "none";
    assert.deepEqual(await afterRestart(), ["mine", "second"]);
  });

  test(`a theme saved while the storage cannot be read joins the others (${kind})`, async () => {
    storage.trouble = kind;
    const themes = await start();
    assert.equal(themes.saveCustomTheme(theme("new")), true);
    await settle();
    storage.trouble = "none";
    assert.deepEqual(await afterRestart(), ["mine", "new", "second"]);
  });

  test(`with the other storage full as well, a save says that it failed (${kind})`, async () => {
    storage.trouble = kind;
    storage.localFull = true;
    const themes = await start();
    assert.equal(themes.saveCustomTheme(theme("new")), false);
    assert.deepEqual(names(themes.getCustomThemes()), []);
    await settle();
    storage.trouble = "none";
    storage.localFull = false;
    assert.deepEqual(await afterRestart(), ["mine", "second"]);
  });

  test(`a storage that answers again gives the themes back without a restart (${kind})`, async () => {
    storage.trouble = kind;
    const themes = await start();
    assert.deepEqual(names(themes.getCustomThemes()), []);
    storage.trouble = "none";
    let told = 0;
    themes.subscribeCustomThemes(() => told++);
    await settle();
    assert.deepEqual(names(themes.getCustomThemes()), ["mine", "second"]);
    assert.ok(told > 0, "the open page hears of it");
  });
}

test("a theme removed while the storage is out of reach does not come back", async () => {
  storage.trouble = "read";
  const themes = await start();
  themes.saveCustomTheme(theme("mine"));
  themes.removeCustomTheme("user:mine");
  storage.trouble = "none";
  themes.subscribeCustomThemes(() => {});
  await settle();
  assert.deepEqual(names(themes.getCustomThemes()), ["second"]);
  assert.deepEqual(await afterRestart(), ["second"]);
});

test("a write that fails at its end is kept in the other storage", async () => {
  const themes = await start();
  storage.trouble = "commit";
  themes.saveCustomTheme(theme("new"));
  await settle();
  storage.trouble = "none";
  assert.deepEqual(await afterRestart(), ["mine", "new", "second"]);
});

test("themes saved after a write that failed are not replaced by the copy it left", async () => {
  const themes = await start();
  storage.trouble = "commit";
  themes.saveCustomTheme(theme("mine", "first try"));
  await settle();
  storage.trouble = "none";
  themes.saveCustomTheme(theme("mine", "second try"));
  themes.removeCustomTheme("user:second");
  await settle();
  assert.deepEqual(await afterRestart(), ["second try"]);
});

test("restored themes are not replaced by the copy an earlier failed write left", async () => {
  const themes = await start();
  storage.trouble = "commit";
  themes.saveCustomTheme(theme("mine", "first try"));
  await settle();
  storage.trouble = "none";
  await themes.restoreCustomThemes(JSON.stringify([theme("mine", "restored")]));
  assert.deepEqual(await afterRestart(), ["first try (2)", "restored", "second"]);
});

test("a stored list that is no list is left as it is", async () => {
  idb.set("custom-themes", '[{"id":"user:mine"');
  const themes = await start();
  themes.saveCustomTheme(theme("new"));
  await settle();
  assert.equal(idb.get("custom-themes"), '[{"id":"user:mine"');
  assert.deepEqual(await afterRestart(), ["new"]);
});

test("old themes move over once, and a theme saved meanwhile is not left behind", async () => {
  idb.clear();
  local.set(KEY, JSON.stringify([theme("old")]));
  // The save falls into the moment in which the move is being written.
  const themes = await start((loaded) => {
    storage.onPut = () => {
      storage.onPut = null;
      setImmediate(() => loaded.saveCustomTheme(theme("meanwhile")));
    };
  });
  assert.deepEqual(names(themes.getCustomThemes()), ["meanwhile", "old"]);
  assert.deepEqual(await afterRestart(), ["meanwhile", "old"]);
});

test("themes whose move is refused stay where they were", async () => {
  local.set(KEY, JSON.stringify([theme("old")]));
  storage.trouble = "commit";
  await start();
  storage.trouble = "none";
  assert.deepEqual(await afterRestart(), ["mine", "old", "second"]);
});

test("a start with nothing to move writes nothing", async () => {
  await start();
  assert.equal(storage.puts, 0);
});

for (const kind of ["read", "open"] as const) {
  test(`a backup neither forgets nor replaces themes it cannot reach (${kind})`, async () => {
    storage.trouble = kind;
    const themes = await start();
    await assert.rejects(themes.backupCustomThemes());
    assert.equal(await themes.restoreCustomThemes(JSON.stringify([theme("mine", "old")])), false);
    storage.trouble = "none";
    assert.deepEqual(await afterRestart(), ["mine", "second"]);
  });
}

test("restored themes that no storage takes are not in the list either", async () => {
  const themes = await start();
  storage.trouble = "commit";
  storage.localFull = true;
  assert.equal(await themes.restoreCustomThemes(JSON.stringify([theme("new")])), false);
  assert.deepEqual(names(themes.getCustomThemes()), ["mine", "second"]);
});
