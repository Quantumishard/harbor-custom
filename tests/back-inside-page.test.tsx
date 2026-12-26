import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { stepBack } from "../src/lib/app-back.ts";
import { consumeBack, pushBackHandler } from "../src/lib/back-intercept.ts";
import * as sectionBack from "../src/lib/section-back.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

test("Back on the keyboard reaches a page that closes its own inner page", () => {
  const events = new EventTarget();
  let inner = true;
  let left = 0;
  events.addEventListener("harbor:local-back", (event) => {
    if (!inner) return;
    event.preventDefault();
    inner = false;
  });
  const back = (canGoBack: boolean) => stepBack(canGoBack, () => left++, events);

  assert.equal(back(true), true);
  assert.equal(inner, false);
  assert.equal(left, 0, "the inner page closes, the page itself stays");
  assert.equal(back(true), true);
  assert.equal(left, 1);
  assert.equal(back(false), false, "a main page leaves Back to the menu");
});

test("something open over the page takes Back before the page does", () => {
  const events = new EventTarget();
  let asked = 0;
  let closed = 0;
  events.addEventListener("harbor:local-back", (event) => {
    asked++;
    event.preventDefault();
  });
  const remove = pushBackHandler(() => {
    closed++;
    return true;
  });
  try {
    assert.equal(
      stepBack(true, () => assert.equal(consumeBack(), true), events),
      true,
    );
  } finally {
    remove();
  }
  assert.equal(closed, 1);
  assert.equal(asked, 0);
});

const blank = new Proxy({}, { get: () => () => null }) as Record<string, unknown>;
const LISTS = [{ id: "one", items: [], lists: [] }];
const PAGES = {
  "a list in the Library": () =>
    evaluateModule("src/views/library/my-lists-tab.tsx", {
      "lucide-react": blank,
      "@/lib/custom-lists": { MAX_LISTS: 9, sharedLists: { useLists: () => LISTS } },
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/section-back": sectionBack,
      "@/components/lists/create-list-modal": blank,
      "@/components/lists/list-card": {
        ListCard: ({ onOpen }: { onOpen: (id: string) => void }) => (
          <div className="grid">
            <button onClick={() => onOpen("one")} />
          </div>
        ),
      },
      "./list-detail": { ListDetail: () => <p id="inner" /> },
    }).MyListsTab,
  "a group in the Library": () =>
    evaluateModule("src/views/library/my-groups-tab.tsx", {
      "lucide-react": blank,
      "@/components/icons/harbor-mark": blank,
      "@/lib/settings": {
        useSettings: () => ({ settings: { libraryGroups: LISTS }, update: () => {} }),
      },
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/section-back": sectionBack,
      "@/lib/uuid": blank,
      "@/lib/library-groups": blank,
      "./groups/group-editor": blank,
      "./groups/group-detail": { GroupDetail: () => <p id="inner" /> },
      "./groups/group-sections": blank,
    }).MyGroupsTab,
};

for (const [name, load] of Object.entries(PAGES)) {
  test(`Back closes ${name}, and only while the Library is on screen`, async () => {
    await withDomPage(async ({ document, window, render, act }) => {
      Object.assign(globalThis, { sessionStorage: window.sessionStorage });
      const Page = load();
      const inner = () => !!document.getElementById("inner");
      await render(<Page active />);
      assert.equal(consumeBack(), false);
      await act(() => document.querySelector<HTMLElement>(".grid button")!.click());
      assert.equal(inner(), true);

      await render(<Page active={false} />);
      await act(() => assert.equal(consumeBack(), false));
      assert.equal(inner(), true);

      await render(<Page active />);
      await act(() => assert.equal(consumeBack(), true));
      assert.equal(inner(), false);
    });
  });
}

const myLists = () => ({
  "lucide-react": blank,
  "@/lib/custom-lists": { MAX_LISTS: 9, sharedLists: {} },
  "@/lib/i18n": { useT: () => (text: string) => text },
  "@/lib/section-back": sectionBack,
  "@/components/lists/create-list-modal": blank,
  "@/components/lists/list-card": {
    ListCard: ({ onOpen }: { onOpen: (id: string) => void }) => (
      <div className="grid">
        <button onClick={() => onOpen("one")} />
      </div>
    ),
  },
  "./list-detail": { ListDetail: () => <p id="inner" /> },
});

test("Back closes a list in the manga library, and only while Manga is on screen", async () => {
  await withDomPage(async ({ document, window, render, act }) => {
    Object.assign(globalThis, { sessionStorage: window.sessionStorage });
    let topKind = "manga";
    const { MangaLibrary } = evaluateModule("src/views/manga/manga-library.tsx", {
      "lucide-react": blank,
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/view": { useView: () => ({ topKind }) },
      "@/lib/manga-favorites": { useMangaFavorites: () => ({ items: new Map() }) },
      "@/lib/manga-progress": { useMangaProgressList: () => [] },
      "@/lib/manga-lists": { mangaLists: { useLists: () => LISTS } },
      "../library/my-lists-tab": evaluateModule("src/views/library/my-lists-tab.tsx", myLists()),
      "@/components/virtual-grid": blank,
      "@/lib/use-manga-context": blank,
      "@/lib/visibility": blank,
      "@/lib/remote-image-proxy": blank,
      "./use-open-title": { useOpenTitle: () => ({ open: () => {}, missing: new Set() }) },
    });
    const page = () => <MangaLibrary scrollRef={{ current: document.body }} />;
    const inner = () => !!document.getElementById("inner");
    await render(page());
    await act(() => document.querySelector<HTMLElement>(".grid button")!.click());
    assert.equal(inner(), true);
    topKind = "home";
    await render(page());
    await act(() => assert.equal(consumeBack(), false));
    topKind = "manga";
    await render(page());
    await act(() => assert.equal(consumeBack(), true));
    assert.equal(inner(), false);
  });
});

test("Back ends the layout editor of a title page as its Done does", async () => {
  await withDomPage(async ({ document, render, act }) => {
    let topKind = "meta";
    const { DetailLayoutEditor } = evaluateModule("src/views/detail/layout-editor.tsx", {
      "lucide-react": blank,
      "@/components/icons/pencil-outline": blank,
      "@/lib/detail-customization": {
        loadDetailCustomization: () => ({ order: [], hidden: [] }),
      },
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/section-back": sectionBack,
      "@/lib/use-reduced-motion": { useReducedMotion: () => true },
      "@/lib/view": { useView: () => ({ topKind }) },
      "./content-rails": { ContentRails: () => null },
      "./layout-editor.css": {},
    });
    const state = () => document.querySelector("[data-state]")!.getAttribute("data-state");
    await render(<DetailLayoutEditor sections={[]} />);
    await act(() => assert.equal(consumeBack(), false));
    await act(() => document.querySelector<HTMLElement>("[data-state]")!.click());
    assert.equal(state(), "editing");
    topKind = "person";
    await render(<DetailLayoutEditor sections={[]} />);
    await act(() => assert.equal(consumeBack(), false, "another page lies over it"));
    topKind = "meta";
    await render(<DetailLayoutEditor sections={[]} />);
    await act(() => assert.equal(consumeBack(), true));
    assert.equal(state(), "finished");
  });
});

test("Back closes the small lists of the Customize bar before it ends Customize", async () => {
  await withDomPage(async ({ document, render, act }) => {
    const { CustomizeBar } = evaluateModule("src/views/home/customize-bar.tsx", {
      "lucide-react": blank,
      "@/components/icons/pencil-outline": blank,
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/section-back": sectionBack,
    });
    await render(
      <CustomizeBar
        editMode
        customization={{ order: [], hidden: [], renamed: {} }}
        onToggleEdit={() => {}}
        onReset={() => {}}
        availableListRows={[{ id: "one", name: "One" }]}
        onAddListRow={() => {}}
        onTogglePlaySquare={() => {}}
        onToggleMoreInfo={() => {}}
      />,
    );
    const buttons = () => document.querySelectorAll<HTMLElement>("button");
    const closed = buttons().length;
    for (const which of [0, 1]) {
      await act(() => buttons()[which].click());
      assert.ok(buttons().length > closed);
      await act(() => assert.equal(consumeBack(), true));
      assert.equal(buttons().length, closed);
      assert.equal(consumeBack(), false);
    }
  });
});
