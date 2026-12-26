import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { ReactElement } from "react";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";
import { NoSizes, titleLogoParts, waits } from "./helpers/title-logo.ts";

type Title = { id: string; name: string; logo: string };
type Place = (title: Title) => ReactElement;

const say = (text: string) => text;
const parts = {
  ...titleLogoParts(),
  "@/lib/i18n": { useT: () => say },
  "@/lib/settings": { useSettings: () => ({ settings: {} }) },
  "../bp-i18n": { useBpT: () => say },
  "./bp-i18n": { useBpT: () => say },
};
const page = (file: string, name: string, more: Record<string, unknown> = {}) => {
  const source = readFileSync(file, "utf8");
  const shared = new RegExp(`export function ${name}\\b`).test(source);
  return evaluateModule(
    file,
    quietImports({ ...parts, ...more }),
    shared ? source : `${source}\nexport { ${name} };`,
  )[name];
};
const views = "src/views/";
const bigPicture = `${views}big-picture/`;
const metaOf = ({ id, name, logo }: Title) => ({ id, name, logo, type: "movie", background: "bg" });

const TextInstead = page(`${views}play-picker/logo-or-text.tsx`, "LogoOrText");
const LoaderMark = page(`${views}player/loader-logo-or-text.tsx`, "LoaderLogoOrText");
const Wordmark = page("src/components/player/transport/title-wordmark.tsx", "TitleWordmark");
const ConnectMark = page(`${bigPicture}player/bp-connecting.tsx`, "BpConnectMark");
const Identity = page(`${bigPicture}player/bp-player-identity.tsx`, "BpPlayerIdentity");
const AnimeLogo = page(`${bigPicture}bp-anime-hero.tsx`, "BpHeroLogo");
const QueueLogo = page(`${bigPicture}queue/bp-queue-copy.tsx`, "BpQueueLogo");
const PhoneTitle = page(`${views}mobile/mobile-detail/hero.tsx`, "Hero", {
  "@/components/poster": { usePosterChain: () => ({}), Poster: () => null },
});
const PhoneFeatured = page(`${views}mobile/mobile-featured.tsx`, "FeaturedCard");
const PhoneAnime = page(`${views}mobile/mobile-anime.tsx`, "HeroArt");
const TvTitle = page(`${bigPicture}detail/bp-detail-hero.tsx`, "BpDetailHero", {
  "./bp-synopsis": { useBpSynopsis: () => ({}), BpSynopsis: () => null },
  "../use-bp-card-badges": { useBpCardBadges: () => ({ badges: [] }) },
  "../bp-spotlight": { bpFacts: () => [] },
});
const watching: { logo?: string } = {};
const TvWatching = page(`${bigPicture}bp-cw-row.tsx`, "BpCwCard", {
  "./use-bp-art": { useBpArt: () => ({}) },
  "./bp-cw-card-meta": {
    useBpCwCardMeta: () => watching,
    BpCwCardBadges: () => null,
    BpCwCardPill: () => null,
    bpCwCardLabel: () => quick.name,
  },
});
const HomeLogo = page("src/components/hero.tsx", "HeroTitlePlate");
const About = page("src/components/player/xray/xray-about.tsx", "XrayAbout");
const TrailerWait = page(`${views}detail/trailer-overlay.tsx`, "TrailerLoader");
const TrailerElsewhere = page(`${views}detail/trailer-overlay.tsx`, "ExternalTrailerFallback");
const PickerSide = page(`${views}play-picker/modern/modern-side.tsx`, "ModernSide", {
  "../picker-header": { pickerFilmLine: () => "", pickerEpisode: () => null },
  "./modern-context": { useModernContext: () => ({}) },
  "./modern-state": { useModernState: () => ({ filters: {} }) },
  "./modern-rules": { applyModernFilters: () => [], startsAtOnce: () => false },
});
const PickerCard = page(`${views}play-picker/primary-card.tsx`, "PrimaryCard", {
  "@/components/dub-sub-pill": {
    streamDubSub: () => null,
    soundOf: () => [],
    DubSubPill: () => null,
  },
  "./pick-action-button": { pickAction: () => ({}), PickActionButton: () => null },
  "./picker-utils": {
    anyStreamCached: () => false,
    confirmationLabel: () => null,
    streamSummaryParts: () => [],
    displayTitle: () => "",
  },
});
const Kids = page(`${views}kids-detail.tsx`, "KidsDetailView", {
  "@/lib/cinemeta": { meta: async () => null, narrowMediaType: say },
  "@/lib/view": { useView: () => ({}) },
  "./kids/kids-filter": { dropUnreleased: () => [], dropUnsafeGenres: () => [] },
});
const PhoneHero = page(`${views}mobile/mobile-hero.tsx`, "MobileHero", {
  "./mobile-remote": { useMobileRemote: () => ({}) },
  "@/components/anime-hero/use-hero-logos": { useHeroLogos: () => ({}) },
});
let focused: Title;
const Spotlight = page(`${bigPicture}bp-spotlight.tsx`, "BpSpotlight", {
  "./bp-focus-meta": { useBpFocusedMeta: () => metaOf(focused) },
  "@/components/anime-hero/use-hero-logos": { useHeroLogos: () => ({}) },
  "./use-bp-card-badges": { useBpCardBadges: () => ({ badges: [] }) },
  "./bp-backdrop-commit": { useBpCopyGate: (shown: unknown) => ({ shown, on: true }) },
  "./bp-logic": { buildBpFacts: () => [] },
});

/** Where the name is put there by the place itself, so a logo that failed must not shut out a better one. */
const withName: Record<string, Place> = {
  "stream picker": (m) => <TextInstead logo={m.logo} fallbackText={m.name} />,
  "player that loads": (m) => <LoaderMark logo={m.logo} fallbackText={m.name} />,
  "player controls": (m) => (
    <Wordmark src={m.logo} alt={m.name} maxHeight={42} fallback={<b>{m.name}</b>} />
  ),
  "television, connecting": (m) => <ConnectMark logo={m.logo} title={m.name} />,
  "television, player": (m) => <Identity playback={{ logoUrl: m.logo, title: m.name }} />,
  "television, anime": (m) => <AnimeLogo id={m.id} logo={m.logo} title={m.name} />,
  "television, queue": (m) => <QueueLogo id={m.id} logo={m.logo} title={m.name} />,
};
const places: Record<string, Place> = {
  ...withName,
  home: (m) => <HomeLogo id={m.id} name={m.name} logo={m.logo} resolved onError={() => {}} />,
  "phone, title page": (m) => (
    <PhoneTitle
      meta={metaOf(m)}
      logo={m.logo}
      title={m.name}
      genres={[]}
      awardSummary={[]}
      availability={{ local: false, providers: [] }}
    />
  ),
  "phone, featured": (m) => <PhoneFeatured meta={metaOf(m)} logo={m.logo} />,
  "phone, anime": (m) => <PhoneAnime meta={metaOf(m)} logo={m.logo} />,
  "television, title page": (m) => (
    <TvTitle
      meta={metaOf(m)}
      heroLogo={m.logo}
      badges={[]}
      homeServers={[]}
      mark={{}}
      actions={[]}
    />
  ),
  "player, about": (m) => <About meta={metaOf(m)} details={null} />,
  "trailer that loads": (m) => <TrailerWait title={m.name} logo={m.logo} />,
  "trailer elsewhere": (m) => <TrailerElsewhere id="yt" title={m.name} logo={m.logo} />,
  "stream picker, card": (m) => (
    <PickerCard
      meta={metaOf(m)}
      episode={{ name: m.name }}
      stream={{ cached: {}, inLibrary: {}, audioLanguages: [] }}
      debrids={[]}
    />
  ),
  "kids, title page": (m) => <Kids meta={metaOf(m)} />,
  "phone, home": (m) => <PhoneHero slides={[metaOf(m)]} />,
  "television, home": (m) => {
    focused = m;
    return <Spotlight />;
  },
  "television, continue watching": (m) => {
    watching.logo = m.logo;
    return <TvWatching item={{ _id: m.id, name: m.name, type: "movie" }} />;
  },
  "new picker": (m) => <PickerSide meta={metaOf(m)} streams={[]} />,
};

test("the phone's anime page stands on the color of the page, so in a light look nothing is made white there", async () => {
  const asked: boolean[] = [];
  const Anime = page(
    `${views}mobile/mobile-anime.tsx`,
    "HeroArt",
    titleLogoParts({
      peekLogo: (src, onDark) => (asked.push(onDark), { src, look: null }),
    }),
  );
  await withDomPage(async ({ document, render }) => {
    document.documentElement.dataset.themeMode = "light";
    await render(<Anime meta={metaOf(quick)} logo={quick.logo} />);
    assert.deepEqual([...new Set(asked)], [false]);
  });
});

const quick = { id: "one", name: "One", logo: "quick.png" };
const better = { ...quick, logo: "better.png" };
const other = { id: "two", name: "Two", logo: "other.png" };

test.before(
  () =>
    void Object.assign(globalThis, {
      ResizeObserver: NoSizes,
      Image: class {},
      getComputedStyle: () => ({ maxWidth: "80%", maxHeight: "70px", objectPosition: "0% 50%" }),
    }),
);

const logos = (document: Document) =>
  [...document.querySelectorAll("img")].filter((img) =>
    [quick, better, other].some((m) => m.logo === img.getAttribute("src")),
  );
const shown = (document: Document) =>
  logos(document)
    .filter((img) => !waits(img))
    .map((img) => img.getAttribute("src"));

for (const [name, place] of Object.entries(places)) {
  test(`${name}: a title keeps its logo until the better one is there, another title starts anew`, async () => {
    await withDomPage(async ({ document, window, render, act }) => {
      const end = (src: string, type: string) =>
        act(
          () =>
            void logos(document)
              .find((img) => img.getAttribute("src") === src)
              ?.dispatchEvent(new window.Event(type)),
        );
      window.Element.prototype.scrollTo = () => {};
      await render(place(quick));
      const [first] = logos(document);
      const said = first?.closest("[aria-label]")?.getAttribute("aria-label") ?? first?.alt;
      assert.ok(
        said?.includes(quick.name) || first?.alt === quick.name,
        "read out while it still waits",
      );
      await end(quick.logo, "load");
      assert.deepEqual(shown(document), [quick.logo]);
      await render(place(better));
      assert.deepEqual(shown(document), [quick.logo], "nothing goes away before the better one");
      await end(better.logo, "load");
      assert.deepEqual(shown(document), [better.logo]);
      await render(place(other));
      assert.deepEqual(shown(document), [], "the logo of the title before is gone");
      await end(other.logo, "load");
      assert.deepEqual(shown(document), [other.logo]);
      await render(<i />);
      await render(place(quick));
      await end(quick.logo, "error");
      assert.equal(logos(document).length, 0);
      assert.ok(document.body.textContent?.includes(quick.name), "the name stands there");
      await render(place(better));
      await end(better.logo, "load");
      assert.deepEqual(shown(document), [better.logo], "a better one still comes");
    });
  });
}
