import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { useState as useValue } from "react";
import { consumeBack, hasBackHandlers } from "../src/lib/back-intercept.ts";
import * as keyboard from "../src/lib/keyboard-navigation.ts";
import * as sectionBack from "../src/lib/section-back.ts";
import * as listDismiss from "../src/lib/use-list-dismiss.ts";
import { evaluateModule, quietImports, withDomPage, type DomPage } from "./helpers/module-dom.ts";

const imports = (known: Record<string, unknown> = {}) =>
  quietImports({
    "lucide-react": new Proxy({}, { get: () => () => null }),
    "@/lib/i18n": { useT: () => (key: string) => key, t: (key: string) => key },
    "@/lib/keyboard-navigation": keyboard,
    "@/lib/use-list-dismiss": listDismiss,
    ...known,
  });

const catalogs = [
  { key: "a", type: "movie", name: "Quiet", addonName: "Shelf", genres: [] },
  { key: "b", type: "series", name: "Loud", addonName: "Shelf", genres: [] },
];

/** A list that its file keeps to itself. */
const inside = (file: string, name: string, known: Record<string, unknown> = {}) =>
  evaluateModule(file, imports(known), `${readFileSync(file, "utf8")}\nexport { ${name} as Part };`)
    .Part;

const nothing = () => {};
const two = [
  { id: "a", name: "One", label: "One", value: "a", code: "en", count: 2 },
  { id: "b", name: "Two", label: "Two", value: "b", code: "de", count: 1 },
];

/** Every list draws one button closed and its choices as further buttons when open. */
const LISTS: Record<string, () => React.ReactElement> = {
  "the genre on a genre's page": () => {
    const { Header } = evaluateModule(
      "src/views/filter/header.tsx",
      imports({
        "@/lib/feed/tags": { MOVIE_GENRES: { Action: 28, Drama: 18 } },
        "@/lib/view": { useView: () => ({ openFilter: () => {} }) },
        "./brand-hero": { BrandHero: () => null, useBrandArt: () => null },
        "./browsed": { isBrowsed: () => false, browsedId: () => 0 },
      }),
    );
    return <Header filter={{ kind: "genre", mediaType: "movie", name: "Drama", id: 18 }} />;
  },
  "the kind on Catalogs": () => {
    const { CatalogBrowser } = evaluateModule(
      "src/views/catalogs/catalog-browser.tsx",
      imports({
        "@/lib/session-state": { useSessionState: (_: string, first: unknown) => useValue(first) },
        "@/lib/view": { useView: () => ({ openGrid: () => {} }) },
        "@/lib/catalog-browse": { catalogTypeLabelKey: (type: string) => type },
      }),
    );
    return <CatalogBrowser catalogs={catalogs} />;
  },
  "the addon on Catalogs": () => {
    const { AddonFilterSelect } = evaluateModule(
      "src/views/catalogs/addon-filter-select.tsx",
      imports(),
    );
    return (
      <AddonFilterSelect
        addons={[
          { name: "Shelf", count: 2 },
          { name: "Other", count: 1 },
        ]}
        value="all"
        onChange={() => {}}
      />
    );
  },
  "the order of the comments from Trakt": () => {
    Object.assign(globalThis, { localStorage: { getItem: () => null } });
    const { TraktComments } = evaluateModule(
      "src/views/detail/trakt-comments.tsx",
      imports({
        "@/lib/trakt/comments": { fetchComments: () => new Promise(nothing) },
        "@/lib/trakt/session": { getSession: () => null, subscribeSession: () => nothing },
        "@/lib/settings": { useSettings: () => ({ settings: {} }) },
        "@/lib/view": { useView: () => ({}) },
        "./review-translation": { useReviewTranslator: () => ({}) },
      }),
    );
    return <TraktComments resolution={TRAKT} />;
  },
  "the source on the ebooks' page": () => {
    const List = inside("src/views/ebook.tsx", "EBookBrowseDropdown");
    return <List label="" value="a" options={two} onSelect={nothing} />;
  },
  "the source on the page of an ebook": () => {
    const List = inside("src/views/ebook.tsx", "EBookDetailDropdown");
    return <List selected="a" options={two} onSelect={nothing} />;
  },
  "the filters of the media servers": () => {
    const List = inside("src/views/library/media-servers-tab.tsx", "FilterSelect");
    return <List value="a" options={two} onChange={nothing} />;
  },
  "the language of a manga's chapters": () => {
    const List = inside("src/views/manga/manga-detail/chapter-list.tsx", "LangDropdown");
    return <List langs={two} selected="en" onSelect={nothing} />;
  },
  "the source of a manga's chapters": () => {
    const List = inside("src/views/manga/manga-detail/chapter-list.tsx", "SourceFilterDropdown");
    return <List options={two} selected="a" onSelect={nothing} />;
  },
  "the source in the manga reader": () => {
    const { SourceMenu } = evaluateModule(
      "src/views/manga/manga-reader/reader-source-menu.tsx",
      imports(),
    );
    return <SourceMenu sources={two} total={3} active="a" onPick={nothing} />;
  },
  "the chapters in the manga reader": () => {
    Object.assign(globalThis, { requestAnimationFrame: nothing, cancelAnimationFrame: nothing });
    const List = inside("src/views/manga/manga-reader/reader-bar.tsx", "ChapterMenu", {
      "@/lib/manga/sources": { listMangaSources: () => [] },
      "./reader-source-menu": { chapterSourceOf: () => "", loadChapterSource: () => "all" },
    });
    return <List chapters={two} index={0} onJump={nothing} />;
  },
  "the plugin on the plugins' page": () => {
    const { PluginPicker } = evaluateModule("src/views/plugins/plugin-picker.tsx", imports());
    return <PluginPicker plugins={two} value="One" onChange={nothing} />;
  },
  "the country in one's profile": () => {
    const { LocationSelect } = evaluateModule(
      "src/views/profile/location-select.tsx",
      imports({ "./flags": { COUNTRIES: two } }),
    );
    return <LocationSelect value="en" onChange={nothing} />;
  },
};

const TRAKT = { ok: true, target: { kind: "movie", ids: { imdb: "tt1" } } };
/** Where the button of the list is not the first one. */
const PLACE: Record<string, number> = { "the order of the comments from Trakt": 2 };

const buttons = (page: DomPage) => [...page.document.querySelectorAll("button")];

async function opened(page: DomPage, name: string) {
  await page.render(LISTS[name]());
  const closed = buttons(page).length;
  const trigger = buttons(page)[PLACE[name] ?? 0];
  await page.act(() => trigger.click());
  assert.ok(buttons(page).length > closed, "the list opened");
  return { closed, trigger };
}

for (const name of Object.keys(LISTS)) {
  test(`Back closes the open list and stays on the page: ${name}`, async () => {
    await withDomPage(async (page) => {
      const { closed, trigger } = await opened(page, name);
      const choice = buttons(page).find(
        (b) => b !== trigger && trigger.parentElement!.contains(b),
      )!;
      choice.focus();
      let taken = false;
      await page.act(() => {
        taken = consumeBack();
      });
      assert.equal(taken, true, "the list took the Back");
      assert.equal(buttons(page).length, closed, "the list is closed");
      assert.equal(page.document.activeElement === trigger, true, "its button has the focus again");
      assert.equal(hasBackHandlers(), false, "the next Back means the page");
    });
  });

  test(`a click beside the open list closes it: ${name}`, async () => {
    await withDomPage(async (page) => {
      const { closed, trigger } = await opened(page, name);
      const press = (on: Element) =>
        page.act(() => {
          on.dispatchEvent(new page.window.MouseEvent("mousedown", { bubbles: true }));
        });
      await press(trigger);
      assert.ok(buttons(page).length > closed, "a press on the list itself leaves it open");
      await press(page.document.body);
      assert.equal(buttons(page).length, closed);
      assert.equal(hasBackHandlers(), false);
    });
  });
}

test("Back on a mouse closes the account menu and the status list, not the page", async () => {
  await withDomPage(async (page) => {
    const { useAccountMenu } = evaluateModule(
      "src/chrome/account-menu/use-account-menu.ts",
      imports({
        "@/lib/auth": { useAuth: () => ({}) },
        "@/lib/profiles": { useProfiles: () => ({}), useActiveKid: nothing },
        "@/lib/section-back": sectionBack,
        "@/lib/social/presence": { currentStatus: nothing, subscribeStatus: () => nothing },
        "@/lib/theme-auth": { currentAuthor: nothing, subscribeAuthor: () => nothing },
      }),
    );
    let menu: any;
    function Menu() {
      menu = useAccountMenu();
      return <div ref={menu.ref} />;
    }
    await page.render(<Menu />);
    assert.equal(hasBackHandlers(), false);
    for (const open of [() => menu.setMenuOpen(true), () => menu.setStatusOpen(true)]) {
      await page.act(open);
      let taken = false;
      await page.act(() => {
        taken = consumeBack();
      });
      assert.equal(taken, true);
      assert.deepEqual([menu.menuOpen, menu.statusOpen], [false, false]);
      assert.equal(hasBackHandlers(), false, "the next Back means the page");
    }
  });
});

test("a list left open on a page that is out of sight does not eat the Back", async () => {
  await withDomPage(async (page) => {
    const { closed, trigger } = await opened(page, "the addon on Catalogs");
    trigger.parentElement!.checkVisibility = () => false;
    let taken = true;
    await page.act(() => {
      taken = consumeBack();
    });
    assert.equal(taken, false);
    assert.equal(buttons(page).length, closed);
  });
});
