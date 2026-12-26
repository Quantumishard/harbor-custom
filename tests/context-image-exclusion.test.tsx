import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import * as bookPhysics from "../src/lib/manga/book-physics.ts";
import * as bookLiveImages from "../src/views/manga/manga-reader/book-live-images.ts";

// Exercise the production builders/components while isolating music providers,
// native saving, and the third-party WebGL reader from these menu contracts.
function load(relative: string, dependencies: Record<string, any>) {
  const output = ts.transpileModule(readFileSync(new URL(relative, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const module = { exports: {} as any };
  new Function("require", "module", "exports", output)(
    (id: string) => {
      assert.ok(id in dependencies, `unmocked boundary ${id}`);
      return dependencies[id];
    },
    module,
    module.exports,
  );
  return module.exports;
}

const icons = new Proxy({}, { get: () => () => null });
const nothing = () => {};
let artworkSaves = 0;
const navigation = { goToArtist: nothing, goToAlbum: nothing };
const translate = (key: string) => key;
const common = {
  react: React,
  "react/jsx-runtime": jsx,
  "@/components/icons/music-icons": icons,
  "lucide-react": icons,
  "@/components/anchored-menu": { AnchoredMenu: () => null },
  "@/lib/i18n": { useT: () => translate },
  "@/lib/music/artwork-save": {
    saveArtwork: async () => {
      artworkSaves++;
    },
  },
};

test("music track menus retain playback and text copying with artwork saving", async () => {
  const { useMusicTrackMenuItems } = load("../src/components/music/music-track-menu.tsx", {
    ...common,
    "@/components/icons/more-like-this-icon": { MoreLikeThisIcon: () => null },
    "@/lib/music/navigation": {},
    "@/lib/music/playback-origin": {
      getMusicPlaybackOrigin: () => null,
      musicOriginName: () => "",
      musicTitleTarget: () => ({ kind: "album" }),
    },
    "@/lib/music/player": { getMusicState: () => ({ current: null }) },
    "@/lib/listen-together/provider": {
      useListenTogether: () => ({
        followingQueue: false,
        allowGuestQueue: undefined,
        listeners: 0,
      }),
    },
    "@/lib/listen-together/queue": { listenSong: () => null },
    "@/lib/music/use-track-liked": { useMusicTrackLiked: () => false },
    "./use-artist-credits": { useArtistCredits: () => [] },
    "./music-navigate": { useMusicNavigate: () => navigation },
  });
  let played = 0;
  const items = useMusicTrackMenuItems(
    {
      id: "fixture",
      title: "Fixture",
      artist: "Artist",
      artwork: "https://images.example.org/art.jpg",
    },
    { onPlay: () => played++ },
  );
  assert.deepEqual(
    items.map((item: any) => item.id),
    ["play", "next", "similar", "copy", "artwork"],
  );
  await items[0].run();
  assert.equal(played, 1);
  const before = artworkSaves;
  await items.find((item: any) => item.id === "artwork").run();
  assert.equal(artworkSaves, before + 1);
});

test("music album, artist and playlist menus retain image saving alongside normal actions", async () => {
  const { musicItemMenuItems } = load("../src/components/music/music-item-menu.tsx", {
    ...common,
    "@/components/music/music-cover-card": {
      coverCardTitle: (item: any) => item.title || item.name,
    },
    "@/components/music/music-navigate": { useMusicNavigate: () => navigation },
    "@/components/music/music-playlist-picker": {},
    "@/components/music/music-track-menu": {},
    "@/lib/music/player": {},
    "@/lib/music/pinned-playlists": {},
  });
  for (const kind of ["album", "artist", "playlist"]) {
    let opened = 0;
    const items = musicItemMenuItems({
      t: translate,
      item: {
        kind,
        id: "fixture",
        name: "Fixture",
        title: "Fixture",
        artwork: "https://images.example.org/art.jpg",
      },
      onOpen: () => opened++,
    });
    assert.deepEqual(
      items.map((item: any) => item.id),
      ["open", "artwork"],
    );
    await items[0].run();
    assert.equal(opened, 1);
    const before = artworkSaves;
    await items.find((item: any) => item.id === "artwork").run();
    assert.equal(artworkSaves, before + 1);
  }
});

test("book-view reader pages remain a trusted reader target with page image actions and a viewer portal", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Node: dom.window.Node,
    Element: dom.window.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let targetFactory: any;
  const opened: any[] = [];
  let viewerMounts = 0;
  (window as any).FlipBook = class {
    toggleSound() {}
    dispose() {}
    destroy() {}
  };
  const { BookFlip } = load("../src/views/manga/manga-reader/book-view.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": icons,
    "@/lib/context-menu": {
      useContextMenu: () => ({ open: (_event: any, target: any) => opened.push(target) }),
      useContextTarget: (factory: any) => {
        targetFactory = factory;
        return nothing;
      },
    },
    "@/components/context-image-viewer": {
      ContextImageViewer: () => {
        viewerMounts++;
        return null;
      },
    },
    "@/lib/i18n": { useT: () => translate },
    "./flipbook": {
      disposeFlipbook: nothing,
      guardPageLoaded: nothing,
      hasNativeZoom: () => false,
    },
    "./reader-context": { visibleReaderPages: (pages: string[]) => [{ number: 1, src: pages[0] }] },
    "./reader-utils": { measureAspect: async () => 1.4 },
    "@/lib/manga/book-physics": bookPhysics,
    "./book-live-images": bookLiveImages,
    "./chapter-image-cache": {
      chapterImageBlob: async () => new Blob(["fixture"], { type: "image/png" }),
    },
  });
  const root = createRoot(document.querySelector("#root")!);
  try {
    await React.act(() =>
      root.render(
        jsx.jsx(BookFlip, {
          pages: ["https://images.example.org/page.png"],
          rtl: false,
          bg: "black",
          resumePage: 0,
          soundEnabled: false,
          onProgress: nothing,
        }),
      ),
    );
    await React.act(() =>
      window.dispatchEvent(
        new dom.window.CustomEvent("r3d-pagechange", {
          detail: { page: "1", name: "harborBook" },
        }),
      ),
    );
    assert.equal(targetFactory().kind, "actions");
    assert.equal(targetFactory().actions()[0].label, "View page {number}");
    const reader = document.querySelector("[tabindex='0']")!;
    await React.act(() =>
      reader.dispatchEvent(
        new dom.window.MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    assert.equal(opened.at(-1).actions().length, 1);
    await React.act(() => opened.at(-1).actions()[0].run());
    assert.equal(viewerMounts, 1);
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
  }
});

test("rebuilt manga books ignore retired instances and restore the last settled spread", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Node: dom.window.Node,
    Element: dom.window.Element,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  (window as any).matchMedia = () => ({ matches: false });
  const created: any[] = [];
  const dispatch = (name: string, page: string) =>
    window.dispatchEvent(new dom.window.CustomEvent("r3d-pagechange", { detail: { name, page } }));
  (window as any).FlipBook = class {
    Book = {
      onSwipe: (_target: any, phase: string, dx: number) => {
        if (phase === "end") this.turns.push(dx);
      },
    };
    turns: number[] = [];
    constructor(
      _el: any,
      public options: any,
    ) {
      created.push(this);
    }
    toggleSound() {}
    dispose() {}
    destroy() {}
  };
  const { BookFlip } = load("../src/views/manga/manga-reader/book-view.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/context-menu": {
      useContextMenu: () => ({ open: nothing }),
      useContextTarget: () => nothing,
    },
    "@/lib/i18n": { useT: () => translate },
    "@/components/context-image-viewer": { ContextImageViewer: () => null },
    "lucide-react": icons,
    "./reader-context": { visibleReaderPages: () => [] },
    "./flipbook": {
      disposeFlipbook: nothing,
      fitLevel: () => 0,
      guardPageLoaded: nothing,
      hasNativeZoom: () => false,
      nativePan: nothing,
    },
    "./reader-utils": { measureAspect: async () => 1.4 },
    "@/lib/manga/book-physics": bookPhysics,
    "./book-live-images": bookLiveImages,
    "./chapter-image-cache": { chapterImageBlob: async () => new Blob(["fixture"]) },
  });
  const root = createRoot(document.querySelector("#root")!);
  const pages = Array.from({ length: 12 }, (_, i) => `https://images.example.org/${i}.jpg`);
  const reports: any[] = [];
  let api: any;
  const render = (rtl: boolean) =>
    React.act(async () =>
      root.render(
        jsx.jsx(BookFlip, {
          pages,
          rtl,
          bg: "black",
          resumePage: 0,
          pageAspectRatio: 1.4,
          paperPhysics: true,
          soundEnabled: false,
          onProgress: (p: number, sp: string) => reports.push([p, sp]),
          onReady: (a: any) => {
            api = a;
          },
        }),
      ),
    );
  try {
    await render(false);
    const first = created.at(-1);
    assert.ok(first);
    await React.act(async () => {
      dispatch(first.options.name, "1-2");
      dispatch(first.options.name, "5-6");
    });
    assert.deepEqual(reports.at(-1), [4, "5-6"]);
    await render(true);
    const second = created.at(-1);
    assert.notEqual(second.options.name, first.options.name);
    assert.equal(second.options.startPage, 6);
    const n = reports.length;
    await React.act(async () => {
      dispatch(first.options.name, "1-2");
      dispatch(second.options.name, "11-12");
    });
    assert.equal(reports.length, n);
    await React.act(async () => dispatch(second.options.name, "5-6"));
    assert.deepEqual(reports.at(-1), [4, "5-6"]);
    api.dragEnd(true, "next");
    api.dragEnd(true, "prev");
    assert.deepEqual(second.turns, [1, -1]);
    await render(false);
    api.dragEnd(true, "next");
    assert.deepEqual(created.at(-1).turns, [-1]);
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
  }
});
