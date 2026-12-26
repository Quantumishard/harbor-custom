import test from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom";
import { scrollMemory, withEmptyParts } from "./helpers/scroll-page";

type Shown = { mangaId: string; onBack: () => void; onOpenManga: (id: string) => void };

async function mangaPages(page: DomPage) {
  const memory = scrollMemory(page.window);
  let openFromBrowse: (id: string) => void = () => {};
  let shown: Shown | null = null;
  const { MangaView } = evaluateModule(
    "src/views/manga.tsx",
    withEmptyParts({
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/settings": {
        useSettings: () => ({ settings: { mangaEnabled: true }, update() {} }),
      },
      "@/lib/profiles": { useProfiles: () => ({ activeId: "me" }) },
      "@/lib/view": {
        useView: () => ({ ...memory.view, topKind: "manga", setChromeHidden() {} }),
        useScrollMemory: memory.useScrollMemory,
      },
      "@/lib/manga/portable-title": { isPortableMangaId: () => false },
      "@/lib/manga/sources": {
        hasAnyMangaSource: () => true,
        subscribeMangaSources: () => () => {},
      },
      "@/lib/manga/api": { popularManga: async () => [] },
      "@/lib/manga-favorites": { useMangaFavorites: () => ({ items: new Map() }) },
      "@/lib/manga-lists": { mangaLists: { useLists: () => [] } },
      "@/lib/use-manga-context": { MangaContextNavigation: React.createContext(null) },
      "./manga/manga-hero": {
        MangaHero: ({ onOpen }: { onOpen: (id: string) => void }) => {
          openFromBrowse = onOpen;
          return null;
        },
      },
      "./manga/manga-detail": {
        MangaDetail: (props: Shown) => {
          shown = props;
          return <p id="manga">{props.mangaId}</p>;
        },
      },
    }),
  );
  await page.render(<MangaView />);
  return {
    ...memory,
    open: (id: string) => page.act(() => openFromBrowse(id)),
    openRelated: (id: string) => page.act(() => shown!.onOpenManga(id)),
    back: () => page.act(() => shown!.onBack()),
    main: (id: string) => {
      const manga = page.document.querySelector("#manga")!;
      assert.equal(manga.textContent, id);
      return manga.closest("main")!;
    },
  };
}

test("a manga does not open at the place of the one before", () =>
  withDomPage(async (page) => {
    const manga = await mangaPages(page);
    await manga.open("one");
    manga.scrollTo(manga.main("one"), 1500);
    await manga.back();
    await manga.open("two");
    assert.equal(manga.main("two").scrollTop, 0);
  }));

test("each manga has its own place", () =>
  withDomPage(async (page) => {
    const manga = await mangaPages(page);
    await manga.open("one");
    manga.scrollTo(manga.main("one"), 1500);
    await manga.back();
    await manga.open("two");
    manga.scrollTo(manga.main("two"), 700);
    await manga.back();
    await manga.open("one");
    assert.equal(manga.main("one").scrollTop, 1500);
  }));

test("a manga opened from another manga begins at its top", () =>
  withDomPage(async (page) => {
    const manga = await mangaPages(page);
    await manga.open("one");
    manga.scrollTo(manga.main("one"), 1500);
    await manga.openRelated("two");
    assert.equal(manga.main("two").scrollTop, 0);
  }));
