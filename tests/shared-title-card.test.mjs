import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";
import { ImdbIcon } from "../src/components/icons/imdb-icon.tsx";
import { HarborMark } from "../src/components/icons/harbor-mark.tsx";

const output = ts.transpileModule(
  readFileSync(new URL("../src/components/shared-title-card.tsx", import.meta.url), "utf8"),
  {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;

async function fixture(title, friends = []) {
  const dom = new JSDOM("<div id='root'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    IntersectionObserver: undefined,
  });
  const opened = [];
  const snapshots = [];
  const t = (text, values) =>
    Object.entries(values ?? {}).reduce(
      (result, [key, value]) => result.replaceAll(`{${key}}`, String(value)),
      text,
    );
  const dependencies = {
    "@/lib/social/shared-title-reference": {
      readSharedTitle: (value) => value,
      sharedTitleKind: (value) => value.mediaType,
    },
    "@/lib/social/shared-title-metadata": {
      loadSharedTitleMetadata: async (value) => ({
        meta: {
          id: value.id,
          type: value.mediaType === "anime" ? "series" : value.mediaType,
          name: value.title,
          description: "A complete synopsis that remains readable inside its own scrolling region.",
          releaseInfo: "2026",
          imdbRating: "8.4",
          runtime: "110 min",
        },
        mangaId: value.mediaType === "manga" ? "mangaupdates:123" : undefined,
        chapter: value.mediaType === "manga" ? "123" : undefined,
        counts:
          value.mediaType === "series" || value.mediaType === "anime"
            ? { seasons: 1, episodes: 12 }
            : undefined,
      }),
      sharedSeriesCounts: () => ({}),
    },
    "@/lib/social/shared-title-localization": { useSharedTitleText: (meta) => meta },
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/meta-resource": {
      resolveMeta: async (_auth, type, id) => ({
        id,
        type,
        name: title.title,
        releaseInfo: "2026",
        imdbRating: "8.4",
        runtime: "110 min",
        videos: type === "series" ? [{ season: 1 }, { season: 1 }] : [{}],
      }),
    },
    "@/lib/auth": { readActiveStremioAuthKey: () => null },
    "@/lib/settings": {
      useSettings: () => ({ settings: { hoverPreviewEnabled: true, cardHoverStyle: "spotlight" } }),
    },
    "@/lib/smart-play": { smartPlayEpisode: () => undefined },
    "@/lib/view": {
      useView: () => ({
        openMeta: (meta) => opened.push(meta),
        openManga: (id) => opened.push({ id, type: "manga" }),
        openPicker: () => {},
      }),
    },
    "@/lib/theme-auth": { currentAuthor: () => null, subscribeAuthor: () => () => {} },
    "@/lib/social/title-reviews": {
      loadTitleRatingSummary: async (data) => {
        snapshots.push(data);
        return { averageScore: 7.5, friends };
      },
    },
    "@/lib/social/profile-media-meta": {
      profileMediaMeta: (id, type, hint) => ({
        id,
        type: type === "anime" ? "series" : type,
        name: hint.name,
        poster: hint.poster,
      }),
    },
    "@/lib/manga/api": {
      mangaDetail: async (id) => ({ id, title: title.title, lastChapter: "123", year: 2026 }),
    },
    "@/lib/i18n": { useT: () => t },
    "@/components/icons/imdb-icon": { ImdbIcon },
    "@/components/icons/harbor-mark": { HarborMark },
    "@/views/profile/profile-bits": {
      Avatar: ({ src, alias }) => React.createElement("img", { src, alt: alias }),
    },
    "./poster": { Poster: ({ src }) => React.createElement("img", { src, alt: "" }) },
    "./pick-card/card-hover": {
      CardHoverOverlay: () => null,
      cardHoverPosterClass: (style) => style,
    },
    "@/lib/hover-preview/store": { hoverPreviewEnter: () => {}, hoverPreviewLeave: () => {} },
  };
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in dependencies, name);
    return dependencies[name];
  }, api);
  const root = createRoot(document.getElementById("root"));
  await React.act(async () => {
    root.render(React.createElement(api.SharedTitleCard, { title }));
  });
  return {
    dom,
    opened,
    snapshots,
    async click() {
      await React.act(() => document.querySelector("button").click());
    },
    async close() {
      await React.act(() => root.unmount());
      dom.window.close();
    },
  };
}

for (const mediaType of ["movie", "series", "anime", "manga"]) {
  test(`${mediaType} shares show metadata and open their own media view`, async () => {
    const f = await fixture({
      id: mediaType === "manga" ? "manga:123" : "tt123",
      mediaType,
      title: "قصة English طويلة 😭",
    });
    try {
      assert.match(document.body.textContent, /قصة English طويلة 😭/);
      assert.ok(document.querySelector('[aria-label="Harbor users average score 7.5/10"]'));
      if (mediaType === "manga") assert.match(document.body.textContent, /Chapter 123/);
      else assert.ok(document.querySelector('[aria-label="IMDb 8.4/10"] svg[role="img"]'));
      assert.doesNotMatch(document.body.textContent, /undefined|NaN/);
      const synopsis = document.querySelector('[aria-label="Synopsis"]');
      assert.ok(synopsis);
      assert.match(synopsis.className, /overflow-y-auto/);
      assert.doesNotMatch(synopsis.className, /line-clamp/);
      assert.equal(synopsis.tabIndex, 0);
      if (mediaType === "series" || mediaType === "anime") {
        assert.match(document.body.textContent, /12 episodes/);
        assert.doesNotMatch(document.body.textContent, /110 min/);
      }
      if (mediaType === "movie") {
        assert.match(document.body.textContent, /110 min/);
        assert.doesNotMatch(document.body.textContent, /episodes/);
      }
      await f.click();
      assert.equal(f.opened[0].type, mediaType === "anime" ? "series" : mediaType);
      assert.equal(f.snapshots[0].mediaType, mediaType);
    } finally {
      await f.close();
    }
  });
}

test("rating sources use icons and the card shows up to three friends with the remaining count", async () => {
  const friends = Array.from({ length: 4 }, (_, index) => ({
    handle: "friend-" + index,
    alias: "Friend " + index,
    score: 8,
    avatarUrl: "https://fixture.invalid/avatar-" + index,
  }));
  const f = await fixture({ id: "tt123", mediaType: "movie", title: "A shared movie" }, friends);
  try {
    const row = document.querySelector('[aria-label="4 friends rated this"]');
    assert.ok(row);
    assert.equal(row.querySelectorAll("img").length, 3);
    const score = row.previousElementSibling;
    assert.match(score.className, /flex-col/);
    assert.equal(score.firstElementChild.tagName.toLowerCase(), "svg");
    assert.match(score.firstElementChild.getAttribute("class"), /size-3[.]5.*eba018/);
    assert.match(row.textContent, /\+1/);
    assert.equal(
      document.querySelector('[aria-label="Harbor users average score 7.5/10"]').textContent,
      "7.5",
    );
    assert.equal(document.querySelector('[aria-label="IMDb 8.4/10"]').textContent, "IMDb8.4");
  } finally {
    await f.close();
  }
});
