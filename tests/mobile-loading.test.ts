import assert from "node:assert/strict";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import { hookHarness, flushPromises } from "./helpers/hook-harness.ts";
import { loadSource } from "./helpers/load-source.ts";
import { downloadFailureMessage } from "../src/lib/download/download-failure.ts";
import * as mobileSearchResults from "../src/views/mobile/mobile-search-results.ts";

const translate = (key: string) => key;
const shared = {
  "react/jsx-runtime": jsx,
  "lucide-react": {},
  "@/lib/i18n": { useT: () => translate },
};

function mobileSearch(component: string, mocks: Record<string, unknown>) {
  return hookHarness("src/views/mobile/mobile-search.tsx", component, {
    ...shared,
    "@/components/poster": {},
    "@/components/icons/laurel": {},
    "@/components/icons/award-logo": {},
    "@/components/harbor-loader": {},
    "@/components/search/ai-mode-button": {},
    "@/components/search/ai-search-section": {},
    "@/lib/ai-models": {},
    "@/lib/search-context": { useSearch: () => ({ query: "" }) },
    "@/lib/settings": { useSettings: () => ({ settings: { aiSearchKey: "", aiGroqKey: "" } }) },
    "@/lib/auth": { useAuth: () => ({}) },
    "@/lib/providers/tmdb": {},
    "@/lib/cinemeta": {},
    "@/lib/cinemeta-catalog": {},
    "@/lib/providers/rpdb": {},
    "@/lib/catalog-browse": {},
    "@/lib/addons": {},
    "./mobile-detail": {},
    "./mobile-awards": {},
    "./mobile-genre-page": {},
    "./mobile-remote": {},
    "./mobile-search-results": mobileSearchResults,
    "@/components/local-library-brand": {},
    "@/components/media-server-brand": {},
    ...mocks,
  });
}

test("Back and a new Explore selection both invalidate pending results", async () => {
  const old = Promise.withResolvers<unknown[]>();
  const next = Promise.withResolvers<unknown[]>();
  const search = mobileSearch("MobileSearch", {
    "@/lib/cinemeta": {},
    "@/lib/cinemeta-catalog": {
      loadTopCatalog: (type: string, _: unknown, skip: number) =>
        type === "series" ? Promise.resolve([]) : (skip ? next : old).promise,
    },
  });
  const view = () => search.render().props.children[2].props.children.props;
  const open = view().onExplore;
  const first = open({ label: "A", kind: "popular" });
  view().onBack();
  const second = view().onExplore({ label: "B", kind: "trending" });
  next.resolve([{ id: "b" }]);
  await second;
  old.resolve([{ id: "a" }]);
  await first;
  assert.deepEqual(view().catalog.metas, [{ id: "b" }]);
  const dismissed = open({ label: "A", kind: "popular" });
  view().onBack();
  await dismissed;
  assert.equal(view().catalog, undefined);
});

test("a failed invitation lookup prevents selection until retry checks pending friends", async () => {
  let attempts = 0;
  const file = "src/components/together-modal/friend-invite-picker.tsx";
  const picker = hookHarness(file, "FriendInvitePicker", {
    ...shared,
    "@/lib/social/friends": { fetchFriends: async () => [{ id: "a" }, { id: "b" }] },
    "@/lib/social/party-invites": {
      listRoomPartyInvites: async () => {
        if (!attempts++) throw new Error();
        return { pending: [{ id: "invite", to: { id: "a" } }] };
      },
    },
    "@/lib/social/party-invite-store": {},
  });
  const render = () => picker.render({ room: "room" }).props.children;
  render();
  await flushPromises();
  const failed = render();
  assert.ok(failed[2].props.children[2].every((row: any) => row.props.disabled));
  assert.equal(attempts, 1);
  failed[4].props.children[1].props.onClick();
  render();
  await flushPromises();
  const rows = render()[2].props.children[2];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].key, "b");
  assert.equal(rows[0].props.disabled, false);
});

test("native download diagnostics map to stable keys", () => {
  const downloadFailureKey = (detail: string) => downloadFailureMessage(detail, translate);
  assert.equal(downloadFailureKey("private path: os error 112"), "games.stardew.spaceError");
  assert.equal(downloadFailureKey("permission denied"), "games.download.transfer_destination");
  assert.equal(downloadFailureKey("unrecognized detail"), "music.download.failed");
});

test("Stremio rejects malformed success responses and separates sign-in failures", async () => {
  let response = new Response("{}");
  const api = loadSource("src/lib/stremio.ts", {
    "@/lib/safe-fetch": { safeFetch: async () => response },
    "@/lib/resume": {},
    "./anime-detect": {},
    "@/lib/active-profile-id": {},
    "@/lib/nuvio/nuvio-client": {},
    "@/lib/local-cw": {},
    "@/lib/manual-watched": {},
    "@/lib/stremio-unsent-marks": {},
  }) as typeof import("../src/lib/stremio");
  const keys = new Set([api.stremioLoginError(new TypeError("offline"), translate)]);
  for (const status of [200, 401, 429]) {
    response = new Response("{}", { status });
    await assert.rejects(api.login("", ""), (error) => {
      keys.add(api.stremioLoginError(error, translate));
      return true;
    });
  }
  assert.equal(keys.size, 4);
});

test("Anime waits for the last shelf and AniList before offering retry", async () => {
  const last = Promise.withResolvers<never[]>();
  const trending = Promise.withResolvers<never[]>();
  const specs = Array.from({ length: 7 }, (_, i) => ({
    key: String(i),
    fetcher: async () => (i === 6 ? last.promise : []),
  }));
  const page = hookHarness(
    "src/views/mobile/mobile-anime.tsx",
    "MobileAnime",
    {
      ...shared,
      "@/views/home/hooks/use-pinned-rows": { usePinnedCatalogRows: () => [] },
      "@/components/icons/play-filled": {},
      "@/components/title-logo": {},
      "@/components/anime-hero/use-hero-logos": {},
      "@/lib/watchlist": {},
      "@/components/icons/imdb-icon": {},
      "@/lib/anilist/browse": { fetchAnilistTrendingAnime: () => trending.promise },
      "../anime/anime-rows": { SPECS: specs, EMPTY_ROW: { metas: [], ready: false } },
      "../anime/hero-build": { buildHeroSelection: () => ({ metas: [] }) },
      "./mobile-rail": {},
      "./mobile-detail": {},
      "./mobile-remote": {},
    },
    { setTimeout: (run: () => void) => run() },
  );
  const skeleton = page.render().type;
  await flushPromises();
  assert.equal(page.render().type, skeleton);
  last.resolve([]);
  await flushPromises();
  assert.equal(page.render().type, skeleton);
  trending.reject(new Error());
  await flushPromises();
  assert.equal(typeof page.render().props.onRetry, "function");
});

test("an unavailable season is distinct from an empty episode list on phone", async () => {
  let data: unknown = null;
  const { tmdbSeasonEpisodes } = loadSource("src/lib/providers/tmdb/tmdb-details.ts", {
    "./movie-release-dates": {},
    "./tmdb-client": { get: async () => data },
    "./tmdb-image-rungs": {},
    "@/lib/settings/load": {},
    "./tmdb-images": {},
    "./tmdb-image-lang": {},
    "./tmdb-trailers": {},
    "./tmdb-meta-mappers": {},
    "./tmdb-title-fallback": {},
    "@/lib/storage-recovery": {},
    "@/lib/episode-text-language": {},
    "@/lib/season-name": {},
    "@/lib/metadata-ai-translation": {},
    "../anime-episode-build": {},
  }) as typeof import("../src/lib/providers/tmdb/tmdb-details");
  const load = () => tmdbSeasonEpisodes("key", 42, 1, "en", { throwOnFailure: true });
  await assert.rejects(load());
  assert.deepEqual(await tmdbSeasonEpisodes("key", 42, 1, "en"), []);
  data = { episodes: [] };
  assert.deepEqual(await load(), []);
});

test("collection retry and Back ignore late members from another selection", async () => {
  const old = Promise.withResolvers<unknown>();
  const collections = ["a", "b"].map((id) => ({ id, name: id, addonOrigin: { base: "base" } }));
  let attempts = 0;
  const browser = mobileSearch("CollectionsBrowser", {
    "@/lib/catalog-browse": {
      listBrowseCatalogs: async () => [{}],
      loadCollectionPage: async () => (attempts++ ? collections : null),
    },
    "@/lib/addons": {
      isCollectionCatalog: () => true,
      fetchAddonMeta: async () => null,
      loadAddonCatalogPage: async (_base: string, _type: string, id: string) =>
        id === "a" ? old.promise : { metas: [{ id: "second" }], failed: false },
    },
  });
  const render = () => browser.render({ authKey: null }).props.children;
  const body = () => render()[1].props.children;
  render();
  await flushPromises();
  assert.equal(attempts, 1);
  body()[0].props.onRetry();
  render();
  await flushPromises();
  const open = body()[1].props.children[0].props.onOpen;
  const first = open(collections[0]);
  render()[0].props.onBack();
  await open(collections[1]);
  old.resolve({ metas: [{ id: "first" }], failed: false });
  await first;
  assert.deepEqual(body().props.metas, [{ id: "second" }]);
});

test("the installer enables retry at the deadline without fetching again", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  class ManifestRateLimitError extends Error {
    until = 3000;
  }
  let calls = 0;
  const modal = hookHarness(
    "src/views/addons/install-modal.tsx",
    "AddonInstallModal",
    {
      ...shared,
      "react-dom": { createPortal: (node: unknown) => node },
      "@/components/installer-viewport": {},
      "@/components/tv-modal-close": {},
      "@/lib/platform": { isWeb: () => false },
      "@/lib/addon-store": {
        ManifestRateLimitError,
        parseAddonUrl: (url: string) => ({ kind: "ok", url }),
        fetchManifestAt: async () => {
          calls++;
          throw new ManifestRateLimitError();
        },
      },
    },
    {
      document: { body: {} },
      window: { addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout },
    },
  );
  const mode = { kind: "install", url: "https://example.test/manifest.json" };
  const submit = () =>
    modal.render({ mode }).props.children.props.children[3].props.children[1].props;
  submit();
  await flushPromises();
  assert.equal(submit().disabled, true);
  t.mock.timers.tick(1000);
  assert.equal(submit().disabled, true);
  t.mock.timers.tick(1000);
  assert.equal(submit().disabled, false);
  assert.equal(calls, 1);
  modal.unmount();
});
