import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import * as icons from "lucide-react";

// Exercise the actual picker, language ranking and source resolver without live requests.
function load(path: string, deps: Record<string, unknown>) {
  const code = ts.transpileModule(
    readFileSync(new URL("../src/" + path, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const exports: Record<string, any> = {};
  new Function("require", "exports", code)((id: string) => deps[id] ?? {}, exports);
  return exports;
}

test("picker ranks all languages, supports restore, retries a failed pin and downloads Unicode titles", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "https://example.org" });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    IntersectionObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  const root = createRoot(document.getElementById("root")!);
  try {
    const source = load("components/context-menu/poster-source.ts", {
      "@/lib/providers/anime-format": { animeArtworkKind: () => "movie" },
    });
    const rank = load("lib/providers/tmdb/tmdb-image-lang.ts", {
      "@/lib/settings/load": { loadStoredSettings: () => ({ tmdbImageLangs: ["de", "fr", "en"] }) },
      "@/lib/subtitles/language": { normalizeLang: (s: string) => s },
    });
    const base = "https://image.tmdb.org/t/p";
    const meta = {
      id: "tmdb:movie:52",
      type: "movie",
      name: "千と千尋の神隠し",
      poster: base + "/w342/default.jpg",
    };
    let pin = base + "/w342/old.jpg";
    let fail = true,
      closed = false,
      download = "";
    const { PosterPicker } = load("components/context-menu/poster-picker.tsx", {
      react: React,
      "react/jsx-runtime": jsx,
      "lucide-react": icons,
      "../modal-shell": {
        ModalShell: ({ children }: React.PropsWithChildren) => children,
        useModalExit: (close: () => void) => ({ close, closing: false }),
      },
      "@/lib/i18n": { t: (s: string) => s },
      "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey: "fixture" } }) },
      "@/lib/title-poster": {
        useTitlePoster: () => pin,
        clearTitlePoster: () => {
          pin = "";
          return true;
        },
        setTitlePoster: (id: string, url: string) => {
          assert.equal(id, meta.id);
          if (fail) return false;
          pin = url;
          return true;
        },
      },
      "@/lib/download/save-binary": {
        saveImageToDisk: async (_url: string, name: string) => {
          download = name;
          return { saved: true };
        },
      },
      "@/lib/providers/tmdb/tmdb-client": { IMG: base },
      "@/lib/providers/tmdb/tmdb-image-lang": rank,
      "./poster-source": source,
      "@/lib/providers/tmdb/tmdb-images": {
        fetchMovieAssets: async (_key: string, id: string) => {
          assert.equal(id, meta.id);
          return {
            posters: ["es", "en", "fr", "de", "fr"].map((iso_639_1, i) => ({
              iso_639_1,
              file_path: "/" + iso_639_1 + ".jpg",
              vote_average: 10 - i,
            })),
          };
        },
      },
    });
    await React.act(async () =>
      root.render(
        <PosterPicker
          meta={meta}
          onClose={() => {
            closed = true;
          }}
        />,
      ),
    );
    assert.equal(document.querySelector("[data-tv-nav-zone]"), null);
    const items = [...document.querySelectorAll<HTMLElement>("[data-poster]")];
    assert.deepEqual(
      items.slice(1, 5).map((i) => i.dataset.poster?.split("/").pop()),
      ["de.jpg", "fr.jpg", "en.jpg", "es.jpg"],
    );
    assert.equal(items.length, 6);
    const img = items[1].querySelector("img")!;
    await React.act(async () => {
      img.dispatchEvent(new dom.window.Event("load"));
    });
    const click = async (button: HTMLElement) =>
      React.act(async () => {
        button.click();
      });
    const action = (label: string) =>
      [...document.querySelectorAll("button")].find((b) => b.textContent === label)!;
    await click(items[1].querySelector('button[aria-label="Download"]')!);
    assert.equal(download, meta.name + "-poster-2");
    await click(action("poster.restore"));
    assert.equal(pin, "");
    assert.equal(closed, false);
    await click(items[1].querySelector("button")!);
    await click(action("poster.confirm"));
    assert.ok(document.body.textContent?.includes("Could not save changes."));
    assert.equal(closed, false);
    fail = false;
    await click(action("poster.confirm"));
    assert.equal(pin, base + "/w342/de.jpg");
    assert.equal(closed, true);
    await React.act(async () => root.unmount());
    assert.equal(img.hasAttribute("src"), false);
  } finally {
    dom.window.close();
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
