import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import { JSDOM } from "jsdom";
import * as icons from "lucide-react";
import * as React from "react";
import { createRoot } from "react-dom/client";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";
import * as confirmations from "../src/lib/confirm-action.ts";

// Simkl can only delete a title from the whole library: its watched history and rating go with
// it. AniList and MyAnimeList keep progress, score and notes in the list entry. Every place that
// offers "Remove from list" has to say so first.

const dom = new JSDOM("<body><div id='app'></div></body>", { url: "http://localhost/" });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const t = (key: string, vars: Record<string, unknown> = {}) =>
  key.replace(/\{(\w+)\}/g, (_all, name) => String(vars[name]));
const target = { kind: "movie", ids: { imdb: "tt1" } };
let removed: unknown[] = [];
let connected = "Simkl";
/** Whether AniList and MyAnimeList do what they are asked. */
let takes = true;
const entry = { id: 7, status: "CURRENT", anime: { id: 5 }, media: { id: 5, title: {} } };
/** The part of AniList or MyAnimeList that the pages talk to. */
const listService = (name: string, status: string) => ({
  resolveMalMediaId: async () => 5,
  fetchListEntry: async () => ({ entry: { id: 7, status, customLists: [] }, customLists: [] }),
  deleteListEntry: async (id: number) => {
    removed.push(`${name} ${id}`);
    return takes;
  },
});
const Card = ({ onRemove }: { onRemove: () => void }) => (
  <button onClick={onRemove}>Remove from list</button>
);

const mocks: Record<string, unknown> = {
  react: React,
  "react/jsx-runtime": jsx,
  "lucide-react": icons,
  "@/lib/i18n": { useT: () => t },
  "@/lib/confirm-action": confirmations,
  "./confirm-action": confirmations,
  "@/components/lists/list-toast": { emitListToast() {} },
  "@/lib/settings": { useSettings: () => ({ settings: { simklEnableUserRatings: false } }) },
  "@/lib/sfx": { SFX: { click() {}, close() {} } },
  "@/lib/simkl/provider": { useSimkl: () => ({ isConnected: connected === "Simkl" }) },
  "@/lib/simkl/ids": { resolveSimklTarget: async () => target },
  "@/lib/simkl/client": { SimklApiError: class extends Error {} },
  "@/lib/simkl/list-status": {
    clearSimklStatus: async (which: unknown) => void removed.push(which),
    loadSimklStatusMap: async () => new Map([["tt1", "completed"]]),
    statusForId: (map: Map<string, string>, id: string) => map.get(id) ?? null,
    MOVIE_STATUS_ORDER: ["completed"],
    SHOW_STATUS_ORDER: ["completed"],
    SIMKL_STATUS_LABELS: { completed: "Completed" },
  },
  "@/lib/anilist/provider": {
    useAnilist: () => ({ isConnected: connected === "AniList", session: { userId: 1 } }),
  },
  "@/lib/anilist/errors": { isAnilistNotFound: () => false },
  "@/lib/anilist/load-retry": { anilistLoadRetry: () => null },
  "@/lib/anilist/sync": {
    resolveAnilistMediaId: async () => 5,
    resolveAnilistMediaIdStrict: async () => 5,
  },
  "@/lib/anilist/mutations": listService("AniList", "CURRENT"),
  "@/lib/anilist/lists": {
    readCachedCollection: () => null,
    fetchMediaListCollection: async () => [{ isCustomList: false, entries: [entry] }],
  },
  "@/lib/use-anilist-anime-rails": {
    RAIL_ORDER: [{ key: "now", title: "Now", statuses: ["CURRENT"] }],
  },
  "./anilist-entry-card": { AnilistEntryCard: Card },
  "@/lib/mal/provider": { useMal: () => ({ isConnected: connected === "MyAnimeList" }) },
  "@/lib/mal/mutations": listService("MyAnimeList", "watching"),
  "@/lib/mal/lists": {
    readCachedMalList: () => null,
    fetchMalList: async () => [{ entries: [entry] }],
  },
  "@/lib/use-mal-anime-rails": {
    MAL_RAIL_ORDER: [{ key: "now", title: "Now", statuses: ["CURRENT"] }],
  },
  "./mal-entry-card": { MalEntryCard: Card },
  "./shared": {
    FilterBar: () => null,
    Grid: ({ children }: { children: React.ReactNode }) => children,
  },
  "@/lib/tracker-status-events": {
    useTrackerStatusVersion: () => 0,
    notifyTrackerStatusChanged() {},
  },
  "@/components/anchored-menu": {
    AnchoredMenu: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
      open ? children : null,
  },
  "@/components/hover-tooltip": {
    HoverTooltip: ({ children }: { children: React.ReactNode }) => children,
  },
  "./use-bp-focus": { currentBpFocus: () => null, setBpFocus() {} },
};

const loaded = new Map<string, Record<string, any>>();
/** The real file; what it does not get from `mocks` or from `real` is empty. */
const real = [
  "src/lib/tracker-removal.ts",
  "src/lib/dialog.ts",
  "src/views/big-picture/bp-confirm.tsx",
  "src/views/big-picture/bp-back.ts",
  "src/views/big-picture/bp-i18n.ts",
  "src/views/mobile/mobile-detail/sheet-ui.tsx",
];
function load(file: string): Record<string, any> {
  const known = loaded.get(file);
  if (known) return known;
  const exports: Record<string, any> = {};
  loaded.set(file, exports);
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  new Function("require", "exports", code)((id: string) => {
    if (id in mocks) return mocks[id];
    const name = id.replace(/^@\//, "").replace(/^\.\//, "");
    const path = real.find((entry) => entry.replace(/\.tsx?$/, "").endsWith(`/${name}`));
    return path && existsSync(path) ? load(path) : {};
  }, exports);
  return exports;
}

// The window's own dialog is there to show the questions.
confirmations.subscribeConfirmAction(() => {});

let root = createRoot(document.getElementById("app")!);
let opened = 0;
/** Opened anew each time, as a menu is. */
const show = (element: React.ReactElement) =>
  React.act(async () => {
    root.render(<React.Fragment key={++opened}>{element}</React.Fragment>);
  });
const button = (label: string) =>
  [...document.querySelectorAll("button")].find((entry) => entry.textContent!.includes(label));
async function press(label: string) {
  const found = button(label);
  assert.ok(found, `no button "${label}"`);
  await React.act(async () => found.click());
}
/** What stands in the question, wherever it is asked. */
const asked = () => {
  const state = confirmations.getConfirmActionState();
  return state.open ? state.message : (document.body.textContent ?? "");
};
const answer = (yes: boolean) =>
  React.act(async () => confirmations.resolveConfirmAction(yes)) as Promise<void>;

afterEach(async () => {
  await answer(false);
  await React.act(async () => root.unmount());
  root = createRoot(document.getElementById("app")!);
  removed = [];
  connected = "Simkl";
  takes = true;
});

const pages: Array<[string, () => Promise<void>]> = [
  [
    "the title page",
    async () => {
      const { AddToSimklButton } = load("src/views/detail/add-to-simkl-button.tsx");
      await show(<AddToSimklButton harborId="tt1" title="Heat" type="movie" />);
      await press("Completed");
    },
  ],
  [
    "the overflow menu of the title page",
    async () => {
      const { SimklMenuItems } = load("src/views/detail/overflow-sync-items.tsx");
      await show(<SimklMenuItems harborId="tt1" type="movie" onAction={() => {}} />);
      await press("Simkl");
    },
  ],
];

for (const [where, open] of pages) {
  test(`${where}: removing from Simkl asks, and names what goes`, async () => {
    await open();
    await press("Remove from list");
    assert.deepEqual(removed, [], "nothing is removed before the answer");
    assert.match(asked(), /watched history.*rating/i);
    assert.equal(confirmations.getConfirmActionState().destructive, true);
    await answer(false);
    assert.deepEqual(removed, [], "no is no");
    await open();
    await press("Remove from list");
    await answer(true);
    assert.deepEqual(removed, [target]);
  });
}

test("the big picture: removing from Simkl asks, and names what goes", async () => {
  const { useBpTrackers } = load("src/views/big-picture/use-bp-trackers.ts");
  const { BpStatusDialog } = load("src/views/big-picture/bp-status-dialog.tsx");
  let closed = 0;
  const Page = () => {
    const [tracker] = useBpTrackers({ meta: { id: "tt1", type: "movie" }, isMovie: true });
    return tracker ? (
      <BpStatusDialog tracker={tracker} title="Heat" onClose={() => closed++} />
    ) : null;
  };
  await show(<Page />);
  await press("Remove from list");
  assert.deepEqual(removed, []);
  assert.match(asked(), /watched history.*rating/i);
  await press("Cancel");
  assert.deepEqual(removed, []);
  assert.equal(closed, 0, "back in the list of choices");
  await press("Remove from list");
  await press("Remove");
  assert.deepEqual(removed, [target]);
  assert.equal(closed, 1);
});

test("the phone: removing from Simkl asks, and names what goes", async () => {
  const { TrackGroup } = load("src/views/mobile/mobile-detail/track-group.tsx");
  const sent: unknown[] = [];
  let reply = (_ok: boolean) => {};
  await show(
    <TrackGroup
      title="Heat"
      trackers={{ simkl: true, mal: true }}
      isAnime
      isSeriesLike
      reduced
      send={(op: unknown, onResult: typeof reply) => {
        reply = onResult;
        return sent.push(op) > 0;
      }}
    />,
  );
  await press("Simkl");
  await press("Remove from Simkl");
  assert.deepEqual(sent, []);
  assert.match(asked(), /watched history.*rating/i);
  await answer(false);
  assert.deepEqual(sent, []);
  await press("Remove from Simkl");
  await answer(true);
  assert.deepEqual(sent, [{ kind: "simkl", status: null }]);
  assert.equal(button("Simkl")!.textContent!.includes("Not tracked"), false, "not done yet");
  await React.act(async () => reply(true));
  assert.equal(button("Simkl")!.textContent!.includes("Not tracked"), true);
  await press("MyAnimeList");
  await press("Remove from MyAnimeList");
  assert.equal(sent.length, 1);
  assert.match(asked(), /MyAnimeList.*progress.*score/i);
  await answer(true);
  assert.deepEqual(sent.at(-1), { kind: "mal", status: null });
});

type Lists = [service: string, where: string, open: () => Promise<void>, gone: string];
const lists: Lists[] = [
  [
    "AniList",
    "the title page",
    async () => {
      const { AddToAnilistButton } = load("src/views/detail/add-to-anilist-button.tsx");
      await show(<AddToAnilistButton harborId="kitsu:1" title="Trigun" />);
      await press("Watching");
    },
    "AniList 7",
  ],
  [
    "AniList",
    "the overflow menu of the title page",
    async () => {
      const { AnilistMenuItems } = load("src/views/detail/overflow-sync-items.tsx");
      await show(<AnilistMenuItems harborId="kitsu:1" onAction={() => {}} />);
      await press("AniList");
    },
    "AniList 7",
  ],
  [
    "AniList",
    "the library",
    async () => {
      const { AnilistTab } = load("src/views/library/anilist-tab.tsx");
      await show(<AnilistTab />);
    },
    "AniList 7",
  ],
  [
    "MyAnimeList",
    "the title page",
    async () => {
      const { AddToMalButton } = load("src/components/mal/add-to-mal-button.tsx");
      await show(<AddToMalButton harborId="kitsu:1" title="Trigun" />);
      await press("Watching");
    },
    "MyAnimeList 5",
  ],
  [
    "MyAnimeList",
    "the overflow menu of the title page",
    async () => {
      const { MalMenuItems } = load("src/views/detail/overflow-sync-items.tsx");
      await show(<MalMenuItems harborId="kitsu:1" onAction={() => {}} />);
      await press("MAL");
    },
    "MyAnimeList 5",
  ],
  [
    "MyAnimeList",
    "the library",
    async () => {
      const { MalTab } = load("src/views/library/mal-tab.tsx");
      await show(<MalTab />);
    },
    "MyAnimeList 5",
  ],
];

for (const [service, where, open, gone] of lists) {
  test(`${where}: removing from ${service} asks, and names what goes`, async () => {
    connected = service;
    await open();
    await press("Remove from list");
    assert.deepEqual(removed, [], "nothing is removed before the answer");
    assert.match(asked(), new RegExp(`${service}.*progress.*score`, "i"));
    assert.equal(confirmations.getConfirmActionState().destructive, true);
    await answer(false);
    assert.deepEqual(removed, [], "no is no");
    await open();
    await press("Remove from list");
    await answer(true);
    assert.deepEqual(removed, [gone]);
  });
}

for (const [service, , open] of lists.filter(([, where]) => where === "the library")) {
  test(`the library: what ${service} did not remove stays in it`, async () => {
    connected = service;
    takes = false;
    await open();
    await press("Remove from list");
    await answer(true);
    assert.ok(button("Remove from list"));
  });
}

for (const service of ["AniList", "MyAnimeList"]) {
  test(`the big picture: removing from ${service} asks, and shows it again when it stayed`, async () => {
    connected = service;
    takes = false;
    const { useBpTrackers } = load("src/views/big-picture/use-bp-trackers.ts");
    const { BpStatusDialog } = load("src/views/big-picture/bp-status-dialog.tsx");
    let status: string | null = null;
    const Page = () => {
      const [tracker] = useBpTrackers({ meta: { id: "kitsu:1", type: "anime" }, isAnime: true });
      status = tracker?.status;
      return tracker ? (
        <BpStatusDialog tracker={tracker} title="Trigun" onClose={() => {}} />
      ) : null;
    };
    await show(<Page />);
    const was = status;
    await press("Remove from list");
    assert.deepEqual(removed, []);
    assert.match(asked(), new RegExp(`${service}.*progress.*score`, "i"));
    await press("Remove");
    assert.equal(removed.length, 1);
    assert.ok(button("Remove from list"), "back in the list of choices, which says that it failed");
    assert.match(asked(), /Could not remove/);
    assert.ok(was);
    assert.equal(status, was);
  });
}
