import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";
import * as jsxRuntime from "react/jsx-runtime";
import { LANGUAGES } from "@/lib/i18n/languages";
import * as readerPaper from "@/lib/reader-paper";
import { loadSource } from "./helpers/load-source";

type Catalog = Record<string, string>;

const h = React.createElement;
const none = () => null;
const { READER_PAPER_LABEL } = readerPaper;
const IDS = Object.values(READER_PAPER_LABEL);
const LANGS = LANGUAGES.map(({ code }) => code).filter((code) => code !== "en");

const whole = async (lang: string) =>
  (await import(`@/lib/i18n/locales/${lang}`)).default as Catalog;

test("English goes on showing the plain word each paper took over from", async () => {
  const english = await whole("en");
  assert.deepEqual(
    IDS.map((id) => english[id]),
    ["Dark", "Dim", "Light"],
  );
});

// Korean and Vietnamese said the dark and the dim paper with one word.
test("every language names the three papers, each with a word of its own", async () => {
  for (const lang of LANGS) {
    const catalog = await whole(lang);
    const words = IDS.map((id) => catalog[id]);
    assert.ok(
      words.every((word) => word?.trim()),
      `${lang} names every paper`,
    );
    assert.equal(new Set(words).size, words.length, `${lang}: ${words.join(" / ")}`);
  }
});

// Mounts a picker and hands back what it asked the translator for and the page it drew.
async function mount(
  build: (t: (key: string) => string) => React.ReactElement | Promise<React.ReactElement>,
  then?: () => Promise<void>,
) {
  const dom = new JSDOM("<div id='root'></div>");
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const asked: string[] = [];
  const root = createRoot(document.getElementById("root")!);
  try {
    const element = await build((key) => {
      asked.push(key);
      return key;
    });
    await React.act(async () => root.render(element));
    if (then) await then();
    return { asked, html: document.getElementById("root")!.innerHTML };
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
}

const PLAIN = ["Dark", "Dim", "Light"];

function assertOwnWords(asked: string[]) {
  for (const id of IDS) assert.ok(asked.includes(id), `asks for ${id}`);
  for (const plain of PLAIN) assert.ok(!asked.includes(plain), `does not ask for ${plain}`);
}

test("the manga reader's background choices ask for the papers' own words", async () => {
  const { asked } = await mount(
    (t) => {
      const ReaderSettings = loadSource("src/views/manga/manga-reader/reader-settings.tsx", {
        react: React,
        "react/jsx-runtime": jsxRuntime,
        "lucide-react": {
          Check: none,
          Maximize: none,
          Minus: none,
          Moon: none,
          Plus: none,
          RotateCcw: none,
        },
        "@/lib/i18n": { useT: () => t },
        "@/lib/reader-paper": readerPaper,
        "@/lib/settings": { useSettings: () => ({ settings: {}, update: () => {} }) },
        "@/lib/manga/upscale": { mangaUpscaleStatus: async () => ({ installed: false }) },
        // Upstream renamed what the reader takes from here while this was open: both sets of
        // names, so the test holds before and after that change.
        "@/lib/manga/upscale/best": {
          bestModelInstalled: async () => false,
          preferredBestHeight: () => 0,
          bestModelStatus: async () => ({ heights: [] }),
        },
        "./night-reading-settings": { NightReadingSettings: none },
        "./reader-settings-frame": {
          ReaderSettingsFrame: ({
            categories,
            onCategory,
            children,
          }: {
            categories: Array<{ id: string }>;
            onCategory: (id: string) => void;
            children: React.ReactNode;
          }) =>
            h(
              "div",
              null,
              categories.map(({ id }) =>
                h("button", { key: id, "data-category": id, onClick: () => onCategory(id) }),
              ),
              children,
            ),
        },
      }).ReaderSettings as React.ComponentType<Record<string, unknown>>;
      return h(ReaderSettings, {
        prefs: { mode: "paged", bg: "dark" },
        onChange: () => {},
        onClose: () => {},
      });
    },
    async () => {
      const background = document.querySelector<HTMLElement>('[data-category="background"]');
      assert.ok(background, "the settings have a background category");
      await React.act(async () => background.click());
    },
  );
  assertOwnWords(asked);
});

test("the phone remote's manga settings ask for the papers' own words", async () => {
  const { asked } = await mount((t) => {
    const MangaSettingsSheet = loadSource(
      "src/views/mobile/manga-remote/manga-settings-sheet.tsx",
      {
        react: React,
        "react/jsx-runtime": jsxRuntime,
        "lucide-react": { ArrowLeftRight: none, Check: none, Sun: none, Monitor: none },
        "../mobile-remote": {
          useMobileRemote: () => ({
            snapshot: { manga: { bg: "dark", fit: "width" } },
            sendCommand: () => {},
          }),
        },
        "../mobile-sheet-lock": { useRegisterSheet: () => {} },
        "../remote-extras": {
          SHEET_EXIT_CSS: "",
          useSheetDrag: () => ({ handleProps: {}, panelStyle: {} }),
          useSheetPresence: () => ({ render: true, leaving: false }),
        },
        "@/lib/i18n": { useT: () => t },
        "@/lib/reader-paper": readerPaper,
        "@/lib/use-reduced-motion": { useReducedMotion: () => true },
        "../manga-read/remote-upscale-control": { RemoteUpscaleControl: none },
      },
    ).MangaSettingsSheet as React.ComponentType<Record<string, unknown>>;
    return h(MangaSettingsSheet, {
      open: true,
      onClose: () => {},
      showPreview: false,
      onTogglePreview: () => {},
    });
  });
  assertOwnWords(asked);
});

// Dark and Dim were drawn with the same moon, and their words are only read out, so nothing on
// screen told the two apart.
test("the ebook reader's papers ask for their own words and each has an icon of its own", async () => {
  const chosen: string[] = [];
  const icon = (name: string) => () => h("i", { "data-icon": name });
  const { asked, html } = await mount(
    (t) => {
      const ReaderPaperPicker = loadSource("src/views/ebook/reader-paper-picker.tsx", {
        react: React,
        "react/jsx-runtime": jsxRuntime,
        "lucide-react": { Moon: icon("moon"), Sun: icon("sun"), SunDim: icon("sun-dim") },
        "@/lib/i18n": { useT: () => t },
        "@/lib/reader-paper": readerPaper,
      }).ReaderPaperPicker as React.ComponentType<Record<string, unknown>>;
      return h(ReaderPaperPicker, {
        value: "dark",
        edge: "#888",
        onChange: (background: string) => chosen.push(background),
      });
    },
    async () => {
      for (const button of document.querySelectorAll("button")) {
        await React.act(async () => button.click());
      }
    },
  );
  assertOwnWords(asked);
  assert.deepEqual(chosen, ["dark", "dim", "light"]);
  // The translator of this test hands each id back, so a button's name is its paper's id.
  const names = [...html.matchAll(/aria-label="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(names, IDS);
  const icons = [...html.matchAll(/data-icon="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(icons.length, 3);
  assert.equal(new Set(icons).size, 3, `the icons are ${icons.join(", ")}`);
});
