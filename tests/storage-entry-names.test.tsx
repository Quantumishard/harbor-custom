import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import type { ComponentType, ReactNode } from "react";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

type Row = { label: string; desc?: string };

/** The names Storage shows for these stored entries (key and length), largest first. */
async function names(stored: Record<string, number>): Promise<Row[]> {
  const rows: Row[] = [];
  localStorage.clear();
  for (const [key, length] of Object.entries(stored)) localStorage.setItem(key, "x".repeat(length));
  const { StoragePanel } = evaluateModule(
    "src/views/settings/storage-panel.tsx",
    quietImports({
      "@/lib/i18n": {
        useT: () => (text: string, vars?: Record<string, unknown>) =>
          text.replace(/\{(\w+)\}/g, (_, name) => String(vars?.[name])),
      },
      "@/lib/remote-image-proxy": { getThumbCacheSize: async () => null },
      "@/lib/media-cache": { mediaCacheStats: async () => null },
      "@/lib/picker-cache": { pickerCacheCount: async () => 0 },
      "./shared": {
        Section: (props: { title?: string; children?: ReactNode }) =>
          props.title === "Settings storage breakdown" ? props.children : null,
      },
      "./kit": {
        SettingGroup: ({ children }: { children?: ReactNode }) => children,
        SettingRow: ({ label, desc }: Row) => {
          rows.push(desc ? { label, desc } : { label });
          return null;
        },
      },
    }),
  ) as { StoragePanel: ComponentType };
  await withDomPage(({ render }) => render(<StoragePanel />));
  return rows.filter((row, at) => rows.findIndex((other) => other.label === row.label) === at);
}

test("an entry of one profile is named by what it holds, without the profile's id", async () => {
  assert.deepEqual(await names({ "harbor.watchlist.v1.p_my1ecfxn_wu9bl7": 900 }), [
    { label: "Watchlist" },
  ]);
  assert.deepEqual(await names({ "harbor.discover.libImported.p_my1ecfxn_wu9bl7": 9 }), [
    { label: "Discover lib Imported" },
  ]);
});

test("what several profiles store of one kind is one row", async () => {
  assert.deepEqual(
    await names({
      "harbor.watchlist.v1.p_my1ecfxn_wu9bl7": 900,
      "harbor.watchlist.v1.p_my2abcde_kq0aa1": 800,
      "harbor.watchlist.aggregate.v1.p_my1ecfxn_wu9bl7": 700,
      "harbor.localwatchlist.v1.p_my1ecfxn_wu9bl7": 600,
      "harbor.localcw.v1.p_my1ecfxn_wu9bl7": 500,
      "harbor.manga.cache.v2.popular.1": 20,
      "harbor.manga.cache.v2.popular.2": 20,
    }),
    [
      { label: "Watchlist", desc: "4 entries" },
      { label: "Continue Watching" },
      { label: "Manga cache", desc: "2 entries" },
    ],
  );
});

test("lists and what was marked as watched have the names they have in the app", async () => {
  assert.deepEqual(
    await names({
      "harbor.customlists.v1.p_my1ecfxn_wu9bl7": 900,
      "harbor.manualwatched.v1.p_my1ecfxn_wu9bl7": 200,
      "harbor.manualwatched.at.v1.p_my1ecfxn_wu9bl7": 200,
      "harbor.manualwatched.meta.v1.p_my1ecfxn_wu9bl7": 200,
      "harbor.manualwatched.fromremote.v1.p_my1ecfxn_wu9bl7": 100,
      "harbor.manualwatched.dismissed.v1.p_my1ecfxn_wu9bl7": 5,
    }),
    [{ label: "My Lists" }, { label: "Marked as watched", desc: "5 entries" }],
  );
});

test("the names that were there stay, also with a digit in them", async () => {
  assert.deepEqual(
    (
      await names({
        "harbor.heroPool.v1": 900,
        "harbor.settings.shared": 800,
        "harbor.settings": 700,
        "harbor.jikancatalog2.v3": 600,
        "harbor.awards.wikidata.v10": 500,
        "harbor.ebook.openlibrary.v2.abc": 400,
      })
    ).map((row) => row.label),
    [
      "Featured titles cache",
      "Shared preferences",
      "Profile preferences",
      "Anime catalog cache",
      "Awards cache",
      "eBook lookup cache",
    ],
  );
});
