import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { settled, withNuvio } from "./helpers/addon-accounts";
import { evaluateModule, quietImports } from "./helpers/module-dom";
import { stremioLibrary } from "./helpers/stremio-library";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const auth = await import("../src/lib/auth.tsx");
const { writeCachedNuvioLibrary } = await import("../src/lib/nuvio/nuvio-library.ts");
const { cloudLibraryPut } = await import("../src/lib/stremio-write-queue.ts");

const { AccountProviderPanel } = evaluateModule(
  "src/views/settings/account/account-provider-panel.tsx",
  quietImports({
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/auth": { ...auth, useStremioUser: () => null },
    "@/lib/settings": {
      useSettings: () => {
        const [settings, update] = useState({ accountProvider: "stremio" });
        return { settings, update };
      },
    },
    "@/lib/stremio": await import("../src/lib/stremio.ts"),
    "@/lib/nuvio/nuvio-client": await import("../src/lib/nuvio/nuvio-client.ts"),
    "../shared": { Section: "section" },
  }),
);

const film = (timeOffset = 0) => ({
  _id: "tt1",
  type: "movie",
  name: "One",
  removed: false,
  temp: false,
  _ctime: "2026-01-01T00:00:00.000Z",
  _mtime: timeOffset ? "2026-12-01T00:00:00.000Z" : "2026-11-01T00:00:00.000Z",
  state: { timeOffset, duration: 600_000, timesWatched: 1, flaggedWatched: 1 },
});

/** The same film stands in the library of both accounts. */
function filmInBoth() {
  const library = stremioLibrary(film());
  withNuvio();
  writeCachedNuvioLibrary(1, [{ content_id: "tt1", content_type: "movie", name: "One" }] as never);
  return library;
}

/** Settings, where the account in use is chosen. */
async function choose(...accounts: string[]) {
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(createElement(AccountProviderPanel)));
  for (const account of accounts) {
    const cards = [...document.querySelectorAll("h3")];
    await act(async () => cards.find((card) => card.textContent === account)!.click());
    await settled();
  }
  await act(async () => root.unmount());
}

test("a film that both accounts have stays in the Stremio library after a try of Nuvio", async () => {
  const library = filmInBoth();
  await choose("Nuvio", "Stremio");
  assert.deepEqual(library.items.get("tt1"), film());
});

test("what waits to be sent to Stremio still waits after a try of Nuvio", async () => {
  const library = filmInBoth();
  library.answers = false;
  await cloudLibraryPut("made-up", film(60_000) as never);
  await choose("Nuvio", "Stremio");
  const waiting = JSON.parse(localStorage.getItem("harbor.stremio.write-queue.v1") ?? "[]");
  assert.deepEqual(
    waiting.map((entry: { item: object }) => entry.item),
    [film(60_000)],
  );
});

test("a list of films to delete that an older version left behind is thrown away", async () => {
  stremioLibrary(film());
  localStorage.setItem("harbor.stremio.expunge-targets.v1", '["tt1"]');
  evaluateModule("src/lib/stremio.ts", quietImports({}));
  assert.equal(localStorage.getItem("harbor.stremio.expunge-targets.v1"), null);
});
