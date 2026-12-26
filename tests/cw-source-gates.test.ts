import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness.ts";
import {
  reconcileCompletedMovies,
  movieCompletionAliasWarmRows,
  isCompletedMovieCheckpoint,
} from "../src/lib/cw-movie-completion.ts";

const item = (id: string, external?: string) => ({
  _id: id,
  type: "series",
  name: id,
  isAnime: true,
  external,
  removed: false,
  _mtime: "2026-10-01T00:00:00Z",
  state: { timeOffset: 100000, duration: 1000000, season: 1, episode: 1 },
});
function harness(bigPicture: boolean, sources: any, privateProfile = false) {
  const settings = { cwSources: { publicmetadb: false, ...sources }, cwPerProfile: privateProfile };
  let enabled = false;
  const masks: any[] = [];
  let trackerItems = [item("kitsu:100", "simkl"), item("kitsu:200", "trakt")];
  const dismissed = new Set<string>();
  const warmed: any[][] = [];
  const local = ["library", "local"].map((source, n) => ({
    id: `kitsu:${300 + n}`,
    type: "series",
    name: source,
    isAnime: true,
    source,
    positionMs: 100000,
    durationMs: 1000000,
    season: 1,
    episode: 1,
    t: Date.now(),
  }));
  const noop = () => {};
  const isCwMember = (row: any) =>
    (row.state?.flaggedWatched ?? 0) === 0 &&
    (!(row.state?.duration > 0) || (row.state.timeOffset ?? 0) / row.state.duration < 0.9);
  const mocks = {
    "@/lib/watched-threshold": { watchedThreshold: () => 85, watchedThresholdForId: () => 85 },
    "@/lib/auth": { useAuth: () => ({ authKey: null }) },
    "@/lib/profiles": {
      useProfiles: () => ({ activeProfile: { id: "test" }, profiles: [] }),
      anyProfileSharesStremioWith: () => true,
    },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/local-cw": {
      listLocalCw: () => local,
      listLocalCwMerged: () => local,
      localCwSourceEnabled: (entry: any, sources: any) =>
        entry.source === "library" ? sources.library : sources.local,
      subscribeLocalCw: () => noop,
      localCwVersion: () => 0,
    },
    "@/lib/feed/external-cw": {
      setExternalCwSources: (mask: any) => masks.push(mask),
      useExternalCw: (active: boolean) => {
        enabled = active;
        return trackerItems;
      },
    },
    "@/lib/stremio": {
      cachedLibrary: () => undefined,
      ANIME_CLOUD_ID: /^(kitsu|mal):/,
      createCwScan: () => ({ isMember: isCwMember }),
      isCwMember,
      isCwAdvanceSource: (row: any) =>
        row.type === "series" &&
        (row.state?.season ?? 0) >= 1 &&
        (row.state?.episode ?? 0) >= 1 &&
        (row.state?.duration > 0
          ? row.state.timeOffset / row.state.duration >= 0.9
          : (row.state?.flaggedWatched ?? 0) > 0),
      isFinishedSeriesCheckpoint: (row: any) =>
        row.type === "series" &&
        (row.state?.season ?? 0) >= 1 &&
        (row.state?.episode ?? 0) >= 1 &&
        (row.state?.duration > 0
          ? row.state.timeOffset / row.state.duration >= 0.9
          : (row.state?.flaggedWatched ?? 0) > 0),
      cwMemberViaResume: () => false,
      cwSortKey: () => 1,
      sortCwCandidates: (items: any[]) => items,
      episodeFromVideoId: () => null,
      library: async () => [],
      isAnimeCwItem: () => true,
    },
    "@/views/anime/use-anime-addon-rows": { useAnimeAddonRows: () => [] },
    "@/lib/anime-cw-absorb": { absorbCloudAnimeCw: noop },
    "@/lib/anime-detect": { detectAnimeForCw: noop, useDetectedAnimeVersion: () => 0 },
    "@/lib/cw-dismiss": {
      isCwDismissed: (i: any) => dismissed.has(i._id),
      withoutDismissed: (items: any[]) => items.filter((i) => !dismissed.has(i._id)),
      useCwDismissVersion: () => 0,
    },
    "@/lib/anime-cw-ids": { animeCwIdsVersion: () => 0, subscribeAnimeCwIds: () => noop },
    "@/lib/cw-movie-completion": {
      reconcileCompletedMovies,
      movieCompletionAliasWarmRows,
      isCompletedMovieCheckpoint,
    },
    "@/lib/cw-anime-identity": {
      dedupeAnimeCw: (items: any[]) =>
        items.reduce((out: any[], next: any) => {
          const id = next._id ?? next.id;
          const at = out.findIndex((i) => (i._id ?? i.id) === id);
          if (at < 0) out.push(next);
          else out[at] = { ...out[at], cwMembers: [...(out[at].cwMembers ?? [out[at]]), next] };
          return out;
        }, []),
      warmCwAnimeIdentities: async (items: any[]) => {
        warmed.push(items);
      },
    },
    "@/lib/providers/anime-franchise-root": { franchiseRootSync: (id: string) => id },
    "@/lib/hover-preview/store": { publishResumeStates: noop },
    "@/lib/run-lanes": {},
    "@/lib/manual-watched": {
      manualWatchedLibraryItems: () => [],
      subscribeManualWatched: () => noop,
      manualWatchedVersion: () => 0,
    },
    "@/lib/active-profile-id": { isNuvioProviderActive: () => false },
    "@/lib/use-state-of": { useStateOf: (_whose: any, initial: any) => [initial, noop] },
    "@/lib/use-anime-library": { useAnimeLibrary: () => [] },
  };
  const h = hookHarness(
    bigPicture ? "src/views/big-picture/use-bp-anime-cw.ts" : "src/lib/continue-watching.ts",
    bigPicture ? "useBpAnimeCwBase" : "useContinueWatching",
    mocks,
    {
      window: {
        setTimeout: () => 1,
        clearTimeout: noop,
        addEventListener: noop,
        removeEventListener: noop,
      },
      document: { visibilityState: "visible", addEventListener: noop, removeEventListener: noop },
    },
  );
  return {
    settings,
    masks,
    warmed,
    dismissed,
    useLocalMovie(id: string, t = Date.parse("2025-12-01T12:00:00Z")) {
      local.splice(0, local.length, {
        id,
        type: "movie",
        name: "Thunderbolts*",
        isAnime: false,
        source: "local",
        positionMs: 600_000,
        durationMs: 7_600_000,
        t,
      } as any);
    },
    publishTrackerItems(next: typeof trackerItems) {
      trackerItems = next;
    },
    get enabled() {
      return enabled;
    },
    ids() {
      const result = h.render();
      return (bigPicture ? result.raw : result).map((i: any) => i._id ?? i.id);
    },
  };
}

for (const bigPicture of [false, true]) {
  test(`${bigPicture ? "Big Picture anime" : "shared CW"}: library fallback follows the library toggle`, () => {
    const h = harness(bigPicture, { library: true, local: false, simkl: false, trakt: false });
    assert.deepEqual(h.ids(), ["kitsu:300"]);
    h.settings.cwSources = { library: false, local: true, simkl: false, trakt: false };
    assert.deepEqual(h.ids(), ["kitsu:301"]);
  });
  test(`${bigPicture ? "Big Picture anime" : "shared CW"}: Simkl refresh does not require Trakt`, () => {
    const h = harness(bigPicture, { library: false, local: false, simkl: true, trakt: false });
    assert.deepEqual(h.ids(), ["kitsu:100"]);
    assert.equal(h.enabled, true);
    h.publishTrackerItems([item("kitsu:101", "simkl"), item("kitsu:200", "trakt")]);
    assert.deepEqual(h.ids(), ["kitsu:101"]);
    h.settings.cwSources = { ...h.settings.cwSources, simkl: false };
    assert.deepEqual(h.ids(), []);
    assert.equal(h.enabled, false);
    assert.deepEqual(h.masks.at(-1), { trakt: false, simkl: false, publicmetadb: false });
  });
  test(`${bigPicture ? "Big Picture anime" : "shared CW"}: private profile excludes shared trackers`, () => {
    const h = harness(bigPicture, { library: false, local: true, simkl: true, trakt: true }, true);
    assert.deepEqual(h.ids(), ["kitsu:301"]);
    assert.equal(h.enabled, false);
  });
}

test("PublicMetaDB progress feeds both shared and Big Picture CW", () => {
  for (const bigPicture of [false, true]) {
    const h = harness(bigPicture, {
      library: false,
      local: false,
      simkl: false,
      trakt: false,
      publicmetadb: true,
    });
    h.publishTrackerItems([item("kitsu:400", "publicmetadb")]);
    assert.deepEqual(h.ids(), ["kitsu:400"]);
    assert.equal(h.enabled, true);
    assert.deepEqual(h.masks.at(-1), {
      trakt: false,
      simkl: false,
      publicmetadb: true,
    });
  }
});

test("identity warmer receives only enabled, visible sources and retains merged provenance", async () => {
  const h = harness(false, { library: true, local: false, simkl: true, trakt: true });
  h.publishTrackerItems([
    item("kitsu:100", "simkl"),
    item("kitsu:100", "trakt"),
    item("kitsu:200", "trakt"),
  ]);
  h.dismissed.add("kitsu:200");
  h.ids();
  await Promise.resolve();
  const warmed = h.warmed.at(-1) ?? [];
  assert.deepEqual(warmed.map((i) => i._id ?? i.id).sort(), ["kitsu:100", "kitsu:300"].sort());
  const merged = warmed.find((i) => (i._id ?? i.id) === "kitsu:100");
  assert.equal(
    merged.cwMembers.length,
    2,
    "the shared card keeps both source checkpoints through toCard",
  );

  const privateHarness = harness(
    false,
    { library: false, local: true, simkl: true, trakt: true },
    true,
  );
  privateHarness.ids();
  await Promise.resolve();
  assert.deepEqual(
    (privateHarness.warmed.at(-1) ?? []).map((i) => i._id ?? i.id),
    ["kitsu:301"],
  );
});

for (const service of ["trakt", "simkl", "publicmetadb"] as const) {
  test(`shared CW: ${service} completion hides an older TMDB local movie through a verified IMDb alias`, () => {
    const sources = {
      library: false,
      local: true,
      trakt: service === "trakt",
      simkl: service === "simkl",
      publicmetadb: service === "publicmetadb",
    };
    const h = harness(false, sources);
    h.useLocalMovie("tmdb:movie:986056");
    h.publishTrackerItems([
      {
        _id: "tt20969586",
        type: "movie",
        name: "Thunderbolts*",
        isAnime: false,
        external: service,
        removed: false,
        temp: false,
        altIds: ["tmdb:movie:986056"],
        _mtime: "2026-11-19T12:00:00Z",
        state: {
          flaggedWatched: 1,
          timeOffset: 0,
          duration: 7_600_000,
          lastWatched: "2026-11-19T12:00:00Z",
        },
      } as any,
    ]);
    assert.deepEqual(
      h.ids(),
      [],
      "a newer tracker completion suppresses the older local checkpoint",
    );
    assert.ok(
      h.warmed.some(
        (batch) =>
          batch.some((row) => row._id === "tt20969586") &&
          batch.some((row) => row._id === "tmdb:movie:986056"),
      ),
      "source-allowed external completions also participate in alias warming",
    );
    h.settings.cwSources = { ...sources, [service]: false };
    assert.deepEqual(
      h.ids(),
      ["tmdb:movie:986056"],
      "disabled external tracker must not suppress a private local checkpoint",
    );
  });
}

test("shared CW: per-profile privacy blocks external completion evidence", () => {
  const h = harness(
    false,
    {
      library: false,
      local: true,
      trakt: true,
      simkl: false,
    },
    true,
  );
  h.useLocalMovie("tt20969586");
  h.publishTrackerItems([
    {
      _id: "tt20969586",
      type: "movie",
      name: "Thunderbolts*",
      external: "trakt",
      removed: false,
      temp: false,
      _mtime: "2026-11-19T12:00:00Z",
      state: {
        timeOffset: 0,
        duration: 7_600_000,
        flaggedWatched: 1,
        lastWatched: "2026-11-19T12:00:00Z",
      },
    } as any,
  ]);
  assert.deepEqual(h.ids(), ["tt20969586"]);
});
