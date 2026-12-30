import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { loadSource } from "./helpers/load-source.ts";

test("preview, changing sort, loading another page and leaving never update settings", async () => {
  const dom = new JSDOM("<main></main>");
  const { window } = dom;
  window.HTMLElement.prototype.scrollTo = () => {};
  Object.assign(globalThis, {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (fn: () => void) => fn(),
  });
  const writes: unknown[] = [];
  const requests: unknown[] = [];
  const shared = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/settings": {
      useSettings: () => ({
        settings: { libraryGroups: [], librarySort: "year", mdblistKey: "key" },
        update: (value: unknown) => writes.push(value),
      }),
    },
  };
  const row = loadSource("src/views/library/groups/group-list-row.tsx", {
    ...shared,
    "@/components/pick-card": { PickCard: () => null },
    "@/components/row": {},
    "@/lib/trakt/provider": { useTrakt: () => ({}) },
    "./group-editor": { groupButtonClass: "" },
    "@/lib/providers/group-list-page": {
      fetchGroupListPage: async (
        _key: string,
        _url: string,
        cursor: string | undefined,
        _refresh: boolean,
        options: unknown,
      ) => {
        requests.push({ cursor, options });
        return { items: [], cursor: cursor ? undefined : "next" };
      },
    },
  });
  const icon = () => null;
  const { MdblistBrowser } = loadSource("src/views/discover/mdblist-browser.tsx", {
    ...shared,
    "lucide-react": { Search: icon, ArrowLeft: icon, ChevronRight: icon, ChevronLeft: icon },
    "@/lib/section-back": { useSectionBack: () => {} },
    "@/lib/uuid": {},
    "../library/groups/group-editor": { groupButtonClass: "" },
    "../library/groups/group-list-row": row,
    "@/lib/providers/mdblist-discovery": {
      discoverLists: async () => ({
        lists: [{ id: "mdb-1", url: "https://mdblist.com/lists/1", name: "Test list" }],
      }),
    },
  }) as typeof import("../src/views/discover/mdblist-browser.tsx");
  const root = createRoot(document.querySelector("main")!);
  const click = async (selector: string) => {
    const el = document.querySelector<HTMLButtonElement>(selector);
    assert.ok(el);
    await React.act(async () => {
      el.click();
    });
  };
  try {
    await React.act(async () => root.render(<MdblistBrowser active close={() => {}} />));
    await click(".grid button");
    const select = document.querySelector("select")!;
    assert.equal(select.value, "released");
    await click("section section button");
    await React.act(async () => {
      select.value = "title";
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    await click("section section button");
    assert.deepEqual(
      requests.slice(2),
      [undefined, "next"].map((cursor) => ({
        cursor,
        options: { sort: "title", order: "asc", title: "" },
      })),
    );
    await click("header button");
    assert.ok(document.querySelector(".grid button"));
    assert.deepEqual(writes, []);
  } finally {
    await React.act(() => root.unmount());
    window.close();
  }
});
