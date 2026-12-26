// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import * as React from "react";
import * as captionSizes from "@/themes/harbor/card-caption";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const h = React.createElement;
const t = (key: string) => `[${key}]`;
const stub =
  (attr: string) =>
  ({ children }: { children?: React.ReactNode } = {}) =>
    h("span", { [attr]: "" }, children);

const posterTitles = evaluateModule("src/components/poster-title.tsx", {});

function factsModule() {
  return evaluateModule("src/themes/harbor/poster-facts.tsx", {
    "lucide-react": { Star: stub("data-star"), Trophy: stub("data-cup") },
    "@/components/card-award": { labelFor: (win: { type: string }) => `${win.type}-label` },
    "@/lib/anime-awards": { awardSourceMeta: () => ({ name: "Crunchyroll" }) },
    "@/lib/i18n": { t, useT: () => t },
    "./card-caption": captionSizes,
  });
}

test("the facts line takes the caption's sizes unless the card brings its own", async () => {
  const { PosterFacts } = factsModule();
  const { CARD_CAPTION } = captionSizes;
  await withDomPage(async ({ document, render }) => {
    await render(h(PosterFacts, { score: "8.4" }));
    const line = document.querySelector("[data-poster-facts]") as HTMLElement;
    assert.equal(line.style.marginTop, `${CARD_CAPTION.factsGap}px`);
    assert.equal(line.style.fontSize, `${CARD_CAPTION.factsSize}px`);
    assert.equal(line.style.lineHeight, String(CARD_CAPTION.factsLineHeight));
    // The spotlight's line has larger text, set by its own classes.
    await render(h(PosterFacts, { score: "8.4", className: "mt-2.5 text-[12.5px]" }));
    const own = document.querySelector("[data-poster-facts]") as HTMLElement;
    assert.deepEqual([own.style.marginTop, own.style.fontSize, own.style.lineHeight], ["", "", ""]);
  });
});

test("facts that do not fit beside the others are left out, not put on a second line", async () => {
  const { PosterFacts } = factsModule();
  const { factsSize, factsLineHeight } = captionSizes.CARD_CAPTION;
  await withDomPage(async ({ document, render }) => {
    const facts = () => document.querySelector("[data-poster-facts] > *") as HTMLElement;
    const end = h("i", { id: "end" });
    await render(h(PosterFacts, { score: "8.4", isNew: true, dub: true, awardYear: "2024", end }));
    assert.equal(facts().textContent, "8.4[New][Dub]2024");
    assert.equal(facts().style.height, `${factsSize * factsLineHeight}px`);
    assert.ok(facts().classList.contains("overflow-hidden"));
    // Friends' faces stand beside the facts, so they are never the ones left out.
    assert.ok(facts().nextElementSibling === document.getElementById("end"));
    // The spotlight has room for more than one line.
    await render(h(PosterFacts, { score: "8.4", dub: true, className: "mt-2.5" }));
    assert.ok(!document.querySelector("[data-poster-facts] .overflow-hidden"));
  });
});

test("the line's last item stays mounted when the facts arrive, and needs no fact", async () => {
  const { PosterFacts } = factsModule();
  await withDomPage(async ({ document, render }) => {
    const end = h("i", { id: "end" });
    await render(h("div", null, h(PosterFacts, { end })));
    const item = document.getElementById("end");
    const line = document.querySelector("[data-poster-facts]") as HTMLElement;
    assert.equal(item?.parentElement === line, true);
    // No fact, no gap above the line: with nothing to show in it, it has no height.
    assert.equal(line.style.marginTop, "");
    await render(h("div", null, h(PosterFacts, { end, score: "8.4", dub: true })));
    assert.equal(document.getElementById("end") === item, true);
    assert.equal(document.querySelector("[data-poster-facts]")?.lastElementChild === item, true);
    // Without the item an empty line is not drawn at all, as before.
    await render(h("div", { id: "box" }, h(PosterFacts, { end: false })));
    assert.equal(document.getElementById("box")?.childElementCount, 0);
  });
});

test("a score that is still looked up keeps its place on the line", async () => {
  const { PosterFacts, hasPosterFacts } = factsModule();
  assert.equal(hasPosterFacts({ scorePending: true }), true);
  await withDomPage(async ({ document, render }) => {
    const first = () => document.querySelector("[data-poster-facts] span");
    await render(h(PosterFacts, { scorePending: true, dub: true }));
    const held = first();
    assert.ok(held?.classList.contains("invisible"));
    // One digit, a point, one digit: as wide as the score that will stand there.
    assert.match(held?.textContent ?? "", /^\d\.\d$/);
    assert.equal(held?.nextElementSibling?.textContent, "[Dub]");
    await render(h(PosterFacts, { score: "8.4", dub: true }));
    assert.ok(first() === held);
    assert.ok(!held?.classList.contains("invisible"));
    assert.equal(held?.textContent, "8.4");
    await render(h(PosterFacts, { dub: true }));
    assert.equal(first()?.textContent, "[Dub]");
  });
});

test("where no score was found a dash keeps its place beside the other facts", async () => {
  const { PosterFacts, hasPosterFacts } = factsModule();
  await withDomPage(async ({ document, render }) => {
    const first = () => document.querySelector("[data-poster-facts] span");
    await render(h(PosterFacts, { scorePending: true, dub: true }));
    const held = first();
    await render(h(PosterFacts, { scoreMissing: true, dub: true }));
    assert.ok(first() === held);
    assert.ok(!held?.classList.contains("invisible"));
    assert.equal(held?.getAttribute("title"), "[Not rated]");
    // The number that is not seen under the dash makes it as wide as a score.
    assert.match(held?.querySelector(".invisible")?.textContent ?? "", /^\d\.\d$/);
    assert.match(held?.querySelector(".absolute")?.textContent ?? "", /^–$/);
    assert.equal(held?.nextElementSibling?.textContent, "[Dub]");
    // Alone it says nothing worth a line.
    assert.equal(hasPosterFacts({ scoreMissing: true }), false);
    await render(h("div", { id: "box" }, h(PosterFacts, { scoreMissing: true })));
    assert.equal(document.getElementById("box")?.childElementCount, 0);
    const end = h("i", null, "friends");
    await render(
      h("div", { id: "box" }, h(PosterFacts, { scoreMissing: true, className: "", end })),
    );
    assert.equal(document.getElementById("box")?.textContent, "friends");
  });
});

test("the facts line shows score, New, Dub and the award year with its title", async () => {
  const { PosterFacts } = factsModule();
  await withDomPage(async ({ document, render }) => {
    await render(
      h(PosterFacts, {
        score: "8.4",
        isNew: true,
        dub: true,
        awardYear: "2026",
        awardTitle: "Crunchyroll · Best Director (2026)",
      }),
    );
    const line = document.querySelector("[data-poster-facts]");
    assert.ok(line);
    const text = line.textContent ?? "";
    assert.match(text, /8\.4/);
    assert.match(text, /\[New\]/);
    assert.match(text, /\[Dub\]/);
    assert.match(text, /2026/);
    const award = [...line.querySelectorAll("[title]")].find((el) =>
      el.textContent?.includes("2026"),
    );
    assert.equal(award?.getAttribute("title"), "Crunchyroll · Best Director (2026)");
    // Digits keep their order in right-to-left pages.
    assert.equal(
      [...line.querySelectorAll("[dir]")].every((el) => el.getAttribute("dir") === "ltr"),
      true,
    );
    assert.equal(line.querySelectorAll("[dir='ltr']").length, 2);
  });
});

test("the facts line shows a rerun or in-cinema mark where New would be", async () => {
  const { PosterFacts } = factsModule();
  await withDomPage(async ({ document, render }) => {
    await render(h(PosterFacts, { status: "rerun", statusYear: "1999" }));
    const line = document.querySelector("[data-poster-facts]");
    assert.match(line?.textContent ?? "", /\[Rerun\] · 1999/);
    await render(h(PosterFacts, { status: "cinema" }));
    assert.match(document.querySelector("[data-poster-facts]")?.textContent ?? "", /\[In Cinema\]/);
  });
});

test("the facts line renders nothing when there is no fact", async () => {
  const { PosterFacts } = factsModule();
  await withDomPage(async ({ document, render }) => {
    await render(h("div", { id: "box" }, h(PosterFacts, {})));
    assert.equal(document.getElementById("box")?.childElementCount, 0);
    await render(h("div", { id: "box" }, h(PosterFacts, { details: ["", "  "] })));
    assert.equal(document.getElementById("box")?.childElementCount, 0);
  });
});

test("facts follow the card's own state and the settings that hide badges", () => {
  const { posterFactsFrom } = factsModule();
  const anime = { year: 2024, source: "crunchyroll", categoryName: "Anime of the Year" };
  const base = {
    badges: [
      { kind: "rating", source: "mal", value: "8.5" },
      { kind: "rt", value: 90 },
    ],
    ratingPending: false,
    ratingMissing: false,
    isNew: true,
    rerun: false,
    inCinema: false,
    year: "2024",
    showCardBadges: true,
    hasDub: true,
    awardDisplay: "badge",
    animeWin: anime,
    classicWin: null,
  };
  assert.deepEqual(posterFactsFrom(base), {
    score: "8.5",
    scorePending: false,
    scoreMissing: false,
    isNew: true,
    dub: true,
    awardYear: "2024",
    awardTitle: "Crunchyroll · Anime of the Year (2024)",
  });
  // The movie marks the poster would have carried as badges: a rerun (with its year), in cinemas.
  const rerun = posterFactsFrom({ ...base, isNew: false, rerun: true, year: "1999" });
  assert.equal(rerun.status, "rerun");
  assert.equal(rerun.statusYear, "1999");
  assert.equal(posterFactsFrom({ ...base, isNew: false, inCinema: true }).status, "cinema");
  assert.equal(posterFactsFrom({ ...base, rerun: true, showCardBadges: false }).status, undefined);
  // No rating source switched on, no score; badges off, no New; awards off, no award.
  const hidden = posterFactsFrom({
    ...base,
    badges: [],
    showCardBadges: false,
    awardDisplay: "none",
  });
  assert.equal(hidden.score, undefined);
  assert.equal(hidden.isNew, false);
  assert.equal(hidden.awardYear, undefined);
  // The first badge is the one the rating pill shows first, without its logo.
  assert.equal(posterFactsFrom({ ...base, badges: [{ kind: "rt", value: 87 }] }).score, "87%");
  assert.equal(
    posterFactsFrom({ ...base, badges: [{ kind: "letterboxd", value: 7.6 }] }).score,
    "3.8",
  );
  // Simkl counts to ten like the star's other sources, so its number keeps its decimal here.
  assert.equal(posterFactsFrom({ ...base, badges: [{ kind: "simkl", value: 7.36 }] }).score, "7.4");
  // No number that the IMDb rating would replace a moment later.
  const waiting = posterFactsFrom({ ...base, ratingPending: true });
  assert.deepEqual([waiting.score, waiting.scorePending], [undefined, true]);
  assert.equal(posterFactsFrom({ ...base, badges: [], ratingMissing: true }).scoreMissing, true);
  const classic = posterFactsFrom({
    ...base,
    animeWin: null,
    classicWin: { type: "oscar", wins: 2 },
  });
  assert.equal(classic.awardYear, "oscar-label");
});

// PosterCard as Harbor rows draw it and as every other theme does, from the same card state.
type CardSetup = {
  harbor: boolean;
  settings?: Record<string, unknown>;
  badges?: unknown[];
  ratingPending?: boolean;
  ratingMissing?: boolean;
  shared?: Record<string, unknown>;
  kids?: boolean;
};

type FriendsProps = { metaId: string; inline?: Record<string, unknown> };

async function renderPoster(setup: CardSetup, check: (root: HTMLElement) => void) {
  const settings = {
    tmdbKey: "",
    rpdbKey: "",
    posterBaseUrl: "",
    posterFocusedCard: false,
    hoverPreviewEnabled: false,
    cardHoverStyle: "default",
    showPosterFriendRatings: false,
    showCardBadges: true,
    top10RibbonSide: "left",
    cardAwardDisplay: "badge",
    awardTabPosition: "bottom",
    watchlistBadge: "topEnd",
    badgePlacement: "bottom",
    showWatchedBadge: true,
    showLocalLibraryBadge: true,
    cardBadgeLimit: 3,
    cardTitleScale: 1,
    hidePosterTitles: false,
    cardHoverShine: false,
    animeCardRating: "mal",
    showMalBadge: true,
    addonOnlyMetadata: false,
    animeTitleLanguage: "english",
    customHoverId: null,
    rowCardStyle: "poster",
    ...setup.settings,
  };
  const win = { year: 2024, source: "crunchyroll", categoryName: "Anime of the Year" };
  const noop = () => {};
  const facts = factsModule();
  const { PickCard } = evaluateModule("src/components/pick-card.tsx", {
    "./poster-title": posterTitles,
    "./card-score-stack": {
      ScoreStack: ({ badges }: { badges: unknown[] }) =>
        h("span", { "data-score-stack": "" }, String(badges.length)),
    },
    "lucide-react": { Bookmark: () => null, Check: () => null },
    "@/components/top-ten-ribbon": { TopTenRibbon: stub("data-top10") },
    "@/lib/cinemeta": { meta: async () => null, narrowMediaType: (x: string) => x },
    "@/lib/context-menu": { useContextMenu: () => ({ open: noop }) },
    "@/lib/i18n": { t, useT: () => t },
    "@/lib/meta-resource": { preferredMeta: async () => null },
    "@/lib/hover-preview/store": {
      hoverPreviewBlur: noop,
      hoverPreviewEnter: noop,
      hoverPreviewFocus: noop,
      hoverPreviewLeave: noop,
    },
    "@/lib/safe-fetch": { safeFetch: async () => ({ ok: false }) },
    "@/lib/providers/anime-kitsu-addon": { animeKitsuMeta: async () => null },
    "@/components/use-card-score-state": {
      useCardScoreState: () => ({
        cardRating: "8.5",
        cardBadges: setup.badges ?? [{ kind: "rating", source: "mal", value: "8.5" }],
        ratingPending: setup.ratingPending ?? false,
        ratingMissing: setup.ratingMissing ?? false,
      }),
    },
    "@/lib/providers/rpdb": {
      needsImdbForPoster: () => false,
      needsTmdbForPoster: () => false,
      rpdbPoster: (_key: string, _id: string, base: string) => base,
    },
    "@/lib/title-poster": { useTitlePoster: () => undefined },
    "@/lib/providers/anime-mapping": {
      externalToKitsu: async () => null,
      kitsuToImdb: async () => null,
      kitsuToTvdb: async () => null,
    },
    "@/lib/providers/tmdb": { useTmdbIdFromImdb: () => undefined, useTmdbImdbId: () => null },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/simkl/title-detail": { simklTitleDetail: async () => null },
    "@/lib/simkl/activities": { getLocalCache: () => null },
    "@/lib/providers/anizip": { aniZipByKitsu: async () => null, aniZipByMal: async () => null },
    "@/lib/view": {
      useViewActions: () => ({ openMeta: noop, openPicker: noop, openManga: noop }),
    },
    "@/components/tv-card": { TvCard: stub("data-tv-card") },
    "@/lib/use-tilt": {
      useTilt: () => ({
        ref: undefined,
        onPointerEnter: noop,
        onPointerMove: noop,
        onPointerLeave: noop,
      }),
    },
    "@/lib/visibility": { observe: () => noop, observeSettled: () => noop },
    "@/lib/request-scheduler": {
      createRequestScheduler: () => ({ schedule: async () => null }),
    },
    "@/components/local-badge": { LocalDot: stub("data-local-dot") },
    "./poster": {
      Poster: ({ children }: { children?: React.ReactNode }) =>
        h("div", { "data-poster": "" }, children),
      useLocalizedPoster: () => ({ url: undefined, localizing: false }),
    },
    "./row": { RowCardWidthContext: React.createContext(null) },
    "@/components/ratings/poster-friend-ratings": {
      PosterFriendRatings: ({ metaId, inline }: FriendsProps) =>
        h("span", { "data-friends": metaId, "data-inline": inline && JSON.stringify(inline) }),
    },
    "@/components/ratings/friend-review-badges": { FriendReviewBadges: () => null },
    "@/lib/social/hover-rating-prefetch": { useHoverRatingPrefetch: noop },
    "./profiled": { useProfiledEffect: noop },
    "./listing-badge-strip": { ListingBadgeStrip: () => null },
    "./pick-card/card-hover": { CardHoverOverlay: () => null, cardHoverPosterClass: () => "" },
    "./pick-card/custom-hover": {
      CustomHoverOverlay: () => null,
      customHoverPosterProps: () => null,
    },
    "./pick-card/use-anime-card-ids": { useAnimeCardIds: () => ({}) },
    "./pick-card/use-expanding-card": {
      ExpandingCardArtwork: () => null,
      useExpandingCard: () => ({
        artwork: undefined,
        onArtworkReady: noop,
        onArtworkError: noop,
        enabled: false,
        expanded: false,
        focusEnabled: false,
        onFocus: noop,
        onBlur: noop,
      }),
    },
    "@/lib/custom-hover": { getCustomHover: () => null },
    "./card-award": {
      ClassicAwardBadge: stub("data-award-badge"),
      ClassicAwardTab: stub("data-award-tab"),
      useClassicAwardWin: () => null,
      AnimeAwardBadge: stub("data-award-badge"),
      AnimeAwardTab: stub("data-award-tab"),
    },
    "@/components/use-card-shared-state": {
      useCardSharedState: () => ({
        hasDub: true,
        showTop10: true,
        inCinema: false,
        rerun: false,
        newBadge: { label: "New" },
        watched: true,
        inWatchlist: true,
        inLocalLibrary: true,
        ...setup.shared,
      }),
    },
    "@/components/card-status-badges": {
      CinemaBadge: stub("data-cinema-badge"),
      RerunBadge: stub("data-rerun-badge"),
      StatusBadge: ({ label }: { label: string }) => h("span", { "data-status-badge": "" }, label),
      KidsStarBadge: stub("data-kids-star"),
      stackTop: () => "top-2",
    },
    "@/lib/anime-awards": { findTopAward: () => win, parseAwardYear: () => 2024 },
    "@/lib/card-anime": { isCardAnimeId: (id: string) => id.startsWith("mal:") },
    "@/themes/harbor/use-harbor-rows": {
      useHarborRows: (opts?: { kids?: boolean }) => setup.harbor && !opts?.kids,
    },
    "@/themes/harbor/poster-facts": facts,
    "@/themes/harbor/card-caption": captionSizes,
  });
  await withDomPage(async ({ document, render }) => {
    await render(
      h(PickCard, {
        meta: { id: "mal:1", type: "series", name: "Frieren", poster: "p.jpg" },
        kids: setup.kids,
      }),
    );
    check(document.querySelector("button[data-media-card]") as HTMLElement);
  });
}

const dubPill = (root: HTMLElement) =>
  [...root.querySelectorAll("span")].find((el) => el.textContent === t("DUB"));

test("off: the poster keeps today's overlays and gets no facts line", async () => {
  await renderPoster({ harbor: false }, (root) => {
    assert.ok(dubPill(root), "DUB pill");
    assert.ok(root.querySelector("[data-score-stack]"), "rating pill");
    assert.ok(root.querySelector("[data-status-badge]"), "New badge");
    assert.ok(root.querySelector("[data-top10]"), "Top 10 ribbon");
    assert.ok(root.querySelector("[data-award-badge]"), "award badge");
    assert.equal(!!root.querySelector("[data-poster-facts]"), false);
    const title = root.querySelector("[data-poster-card-caption] p") as HTMLElement;
    assert.equal(title.style.fontSize, "13px");
    assert.match(title.className, /font-medium/);
  });
});

test("on: only state marks stay on the poster and the facts move under the title", async () => {
  await renderPoster({ harbor: true }, (root) => {
    assert.equal(!!dubPill(root), false);
    assert.equal(!!root.querySelector("[data-score-stack]"), false);
    assert.equal(!!root.querySelector("[data-status-badge]"), false);
    assert.equal(!!root.querySelector("[data-top10]"), false);
    assert.equal(!!root.querySelector("[data-award-badge]"), false);
    assert.equal(!!root.querySelector("[data-award-tab]"), false);
    assert.ok(root.querySelector("[aria-label='[In library]']"), "bookmark stays");
    assert.ok(root.querySelector("[aria-label='[Watched]']"), "watched check stays");
    assert.ok(root.querySelector("[data-local-dot]"), "local dot stays");
    const facts = root.querySelector("[data-poster-card-caption] [data-poster-facts]");
    assert.ok(facts);
    assert.match(facts.textContent ?? "", /8\.5/);
    assert.match(facts.textContent ?? "", /\[New\]/);
    assert.match(facts.textContent ?? "", /\[Dub\]/);
    assert.match(facts.textContent ?? "", /2024/);
    const title = root.querySelector("[data-poster-card-caption] p") as HTMLElement;
    assert.equal(title.style.fontSize, "13.5px");
    assert.match(title.className, /font-semibold/);
  });
});

test("on: no score is seen while the card's rating is looked up", async () => {
  await renderPoster({ harbor: true, ratingPending: true }, (root) => {
    const score = root.querySelector("[data-poster-facts] span");
    assert.ok(score?.classList.contains("invisible"));
    assert.ok(!root.textContent?.includes("8.5"));
  });
});

test("on: a card whose rating was not found says so beside its other facts", async () => {
  await renderPoster({ harbor: true, badges: [], ratingMissing: true }, (root) => {
    assert.match(root.querySelector("[data-poster-facts] span")?.textContent ?? "", /–$/);
  });
});

test("on: award tabs are not drawn on the poster either", async () => {
  await renderPoster({ harbor: true, settings: { cardAwardDisplay: "tabs" } }, (root) => {
    assert.equal(!!root.querySelector("[data-award-tab]"), false);
    assert.match(root.querySelector("[data-poster-facts]")?.textContent ?? "", /2024/);
  });
});

test("on: a rerun or a film in cinemas keeps its mark, under the title", async () => {
  const film = { newBadge: null, rerun: true, inCinema: true };
  await renderPoster({ harbor: false, shared: film }, (root) => {
    assert.ok(root.querySelector("[data-rerun-badge]"), "today: the rerun badge");
  });
  await renderPoster({ harbor: true, shared: film }, (root) => {
    assert.equal(!!root.querySelector("[data-rerun-badge]"), false);
    assert.match(root.querySelector("[data-poster-facts]")?.textContent ?? "", /\[Rerun\]/);
  });
  await renderPoster({ harbor: true, shared: { newBadge: null, inCinema: true } }, (root) => {
    assert.equal(!!root.querySelector("[data-cinema-badge]"), false);
    assert.match(root.querySelector("[data-poster-facts]")?.textContent ?? "", /\[In Cinema\]/);
  });
});

test("on: the settings that hide badges and titles hide their facts", async () => {
  await renderPoster(
    {
      harbor: true,
      badges: [],
      settings: { showCardBadges: false, cardAwardDisplay: "none", cardTitleScale: 1.2 },
    },
    (root) => {
      const text = root.querySelector("[data-poster-facts]")?.textContent ?? "";
      assert.doesNotMatch(text, /8\.5|\[New\]|2024/);
      assert.match(text, /\[Dub\]/);
      const title = root.querySelector("[data-poster-card-caption] p") as HTMLElement;
      assert.equal(title.style.fontSize, `${13.5 * 1.2}px`);
    },
  );
  await renderPoster({ harbor: true, settings: { hidePosterTitles: true } }, (root) => {
    assert.equal(!!root.querySelector("[data-poster-facts]"), false);
    assert.equal(!!root.querySelector("[data-poster-card-caption]"), false);
  });
});

test("on: the poster card's caption takes the sizes of the shared module", async () => {
  const { CARD_CAPTION } = captionSizes;
  await renderPoster({ harbor: true, settings: { cardTitleScale: 1.2 } }, (root) => {
    const caption = root.querySelector("[data-poster-card-caption]") as HTMLElement;
    assert.equal(caption.style.marginTop, `${CARD_CAPTION.top}px`);
    const title = caption.querySelector("p") as HTMLElement;
    assert.equal(title.style.fontSize, `${CARD_CAPTION.titleSize * 1.2}px`);
    assert.equal(title.style.lineHeight, String(CARD_CAPTION.titleLineHeight));
    assert.ok(title.classList.contains(`line-clamp-${CARD_CAPTION.titleLines}`));
    // The room is there from the first frame, so a fact that comes later moves nothing.
    const room = title.parentElement as HTMLElement;
    assert.equal(room.style.minHeight, `${captionSizes.captionRoom(1.2)}px`);
  });
  await renderPoster({ harbor: false, settings: { cardTitleScale: 1.2 } }, (root) => {
    const title = root.querySelector("[data-poster-card-caption] p") as HTMLElement;
    assert.equal(title.parentElement?.style.minHeight, "");
  });
});

const friends = (root: HTMLElement) => [...root.querySelectorAll("[data-friends]")];
const FRIENDS_ON = { showPosterFriendRatings: true };

test("on: friends' faces are the last item of the facts line, not a line of their own", async () => {
  const { CARD_CAPTION } = captionSizes;
  await renderPoster({ harbor: true, settings: FRIENDS_ON }, (root) => {
    assert.equal(friends(root).length, 1);
    const line = root.querySelector("[data-poster-facts]");
    assert.equal(line?.lastElementChild === friends(root)[0], true);
    const inline = JSON.parse(friends(root)[0].getAttribute("data-inline") ?? "null");
    // As tall as the line's text, so the faces do not make it taller.
    assert.equal(inline.height, CARD_CAPTION.factsSize * CARD_CAPTION.factsLineHeight);
    assert.equal(inline.face, 16);
    assert.ok(inline.face <= inline.height);
    assert.equal("marginTop" in inline, false);
    // Without a rating they leave the flow: the card has to hold them, or their box is as wide as
    // the row and counts as on screen for every card in it.
    const holder = friends(root)[0].closest(".relative");
    assert.equal(!!holder && root.contains(holder), true);
  });
});

test("on: a title without facts lets the faces stand alone, with the line's gap", async () => {
  const none = { hasDub: false, newBadge: null };
  const settings = { ...FRIENDS_ON, cardAwardDisplay: "none" };
  await renderPoster({ harbor: true, badges: [], shared: none, settings }, (root) => {
    const line = root.querySelector("[data-poster-facts]") as HTMLElement;
    assert.equal(line.childElementCount, 1);
    assert.equal(line.style.marginTop, "");
    const inline = JSON.parse(friends(root)[0].getAttribute("data-inline") ?? "null");
    assert.equal(inline.marginTop, captionSizes.CARD_CAPTION.factsGap);
  });
});

test("friends' faces keep their own line with titles hidden, in other themes and for kids", async () => {
  const hidden = { ...FRIENDS_ON, hidePosterTitles: true };
  for (const setup of [
    { harbor: true, settings: hidden },
    { harbor: false, settings: FRIENDS_ON },
  ]) {
    await renderPoster(setup, (root) => {
      assert.equal(friends(root).length, 1);
      assert.equal(friends(root)[0].hasAttribute("data-inline"), false);
      const caption = root.querySelector("[data-poster-card-caption]");
      assert.equal(caption?.lastElementChild === friends(root)[0], true);
    });
  }
  await renderPoster({ harbor: true, kids: true, settings: FRIENDS_ON }, (root) => {
    assert.equal(friends(root).length, 0);
  });
  await renderPoster({ harbor: true }, (root) => {
    assert.equal(friends(root).length, 0);
  });
});
