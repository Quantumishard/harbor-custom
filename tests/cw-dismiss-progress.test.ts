// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import ts from "typescript";
import { dedupeCwItems } from "../src/lib/cw-dedupe";
import { flattenCwSourceMembers } from "../src/lib/cw-members.ts";
import {
  CLOUD_OK,
  resolvedEpisodeCoords as realEpisodeCoords,
  type LibraryItem,
} from "../src/lib/stremio";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// `simkl/playback.ts` reads the shared id helpers; the fetch harness must
// provide them, loaded the same way the dedicated simkl tests do.
const simklIds = (() => {
  const code = ts.transpileModule(read("src/lib/simkl/ids.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  new Function("require", "module", "exports", code)(
    () => ({
      anidbToMal: async () => null,
      anilistToMal: async () => null,
      kitsuToMal: async () => null,
    }),
    module,
    module.exports,
  );
  return module.exports;
})();

function animeIdentityHelpers() {
  const code = ts.transpileModule(read("src/lib/cw-anime-identity.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const aliases: Record<string, string> = { "mal:101": "kitsu:900", "anilist:202": "kitsu:900" };
  const mocks: Record<string, unknown> = {
    "./stremio-item-lock": { withItemLock: (_id: string, run: () => Promise<unknown>) => run() },
    "@/lib/anime-cw-ids": {
      getAnimeCanonicalId: (id: string) => aliases[id] ?? null,
      getAnimeCwId: (id: string) => aliases[id] ?? null,
      getAnilistMalAlias: () => null,
      recordAnimeCwId: () => {},
    },
    "@/lib/anime-identity-db": {
      animeDbReadEntries: async () => [],
      animeDbReadEpisodes: async () => [],
    },
    "@/lib/providers/anime-entry": { resolveAnimeEntry: async () => null },
  };
  const module = { exports: {} as Record<string, (...args: any[]) => any> };
  new Function("require", "module", "exports", code)(
    (name: string) => mocks[name],
    module,
    module.exports,
  );
  return module.exports;
}

function dedupeWithSameIdentity(items: LibraryItem[]) {
  return animeIdentityHelpers().dedupeAnimeCw(items);
}

const cwNextDisplayCoords = (() => {
  const code = ts.transpileModule(read("src/lib/cw-next-display.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} as Record<string, (...args: any[]) => any> };
  new Function("module", "exports", code)(module, module.exports);
  return module.exports.cwNextDisplayCoords;
})();

// Run the real dismissal module with isolated storage and no cloud/network writes.
function harness(seed?: string, onChange = () => {}, options: { nuvio?: boolean } = {}) {
  let privateProfile: string | null = null;
  const data = new Map<string, string>();
  if (seed) data.set("harbor.cw.dismissed.v1", seed);
  const resume = new Map<string, { ms: number; t: number }>();
  const cloudWrites: unknown[][] = [];
  const localClears: unknown[][] = [];
  const nuvioDeletes: unknown[][] = [];
  const key = (id: string, s?: number, e?: number) => `${id}|${s}|${e}`;
  const mocks: Record<string, unknown> = {
    "./stremio-item-lock": { withItemLock: (_id: string, run: () => Promise<unknown>) => run() },
    "./cw-profile": { privateCwProfileId: () => privateProfile },
    "./cw-members": { flattenCwSourceMembers },
    react: {
      useSyncExternalStore: (subscribe: (notify: () => void) => () => void) => {
        subscribe(onChange);
        return 0;
      },
    },
    "./resume": {
      readResumeEntry: (id: string, s?: number, e?: number) => resume.get(key(id, s, e)),
      clearResume: (id: string, s?: number, e?: number) => resume.delete(key(id, s, e)),
    },
    "./storage-recovery": {
      setItemWithRecovery: (k: string, v: string) => data.set(k, v),
    },
    "./stremio": {
      CLOUD_OK,
      episodeFromVideoId: (id?: string) => {
        const parts = id?.split(":") ?? [];
        if (parts.length < 3) return null;
        const season = Number(parts[parts.length - 2]);
        const episode = Number(parts[parts.length - 1]);
        return Number.isInteger(season) && Number.isInteger(episode) ? { season, episode } : null;
      },
    },
    "./stremio-write-queue": {
      cloudClearPosition: (...args: unknown[]) => {
        cloudWrites.push(args);
        return Promise.resolve(true);
      },
    },
    "./render-cause": { noteNotify: () => {} },
    "./nuvio/nuvio-client": { getNuvioAccountId: () => (options.nuvio ? "account" : null) },
    "./nuvio/nuvio-sync": {
      isNuvioProviderActive: () => options.nuvio === true,
      resolveNuvioProfileIndex: () => 0,
      deleteWatchProgressFromNuvio: (...args: unknown[]) => {
        nuvioDeletes.push(args);
        return Promise.resolve();
      },
    },
    "./local-cw": {
      clearLocalCw: (...args: unknown[]) => {
        localClears.push(args);
      },
    },
    "@/lib/feed/external-cw": { removeExternalCwItem: () => {} },
    "@/lib/settings/load": {
      loadStoredSettings: () => ({
        cwClearProviderProgress: false,
        cwSources: { trakt: false, simkl: false, publicmetadb: false },
      }),
    },
    "./cw-provider-dismiss": { clearProviderPlayback: async () => ({ failed: [] }) },
  };
  const output = ts.transpileModule(read("src/lib/cw-dismiss.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", "localStorage", output)(
    (name: string) => {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected dependency: ${name}`);
      return mocks[name];
    },
    module,
    module.exports,
    { getItem: (k: string) => data.get(k) ?? null, removeItem: (k: string) => data.delete(k) },
  );
  return {
    api: module.exports as typeof import("../src/lib/cw-dismiss"),
    data,
    setPrivateProfile: (id: string | null) => {
      privateProfile = id;
    },
    setResume: (item: LibraryItem, ms: number, t: number) =>
      resume.set(key(item._id, item.state?.season, item.state?.episode), { ms, t }),
    resume,
    cloudWrites,
    localClears,
    nuvioDeletes,
  };
}

function item(external?: "trakt" | "simkl" | "publicmetadb"): LibraryItem {
  return {
    _id: "tt-test",
    type: "series",
    name: "Test",
    removed: false,
    external,
    _mtime: "2020-01-01T00:00:00Z",
    state: { season: 1, episode: 2, video_id: "tt-test:1:2", timeOffset: 200, duration: 1000 },
  };
}

test("typed TMDB dismissals survive activity on the other media type", () => {
  for (const [watched, hidden] of [
    ["tmdb:tv:123", "tmdb:movie:123"],
    ["tmdb:movie:123", "tmdb:tv:123"],
  ]) {
    const { api } = harness(JSON.stringify({ [watched]: Date.now(), [hidden]: Date.now() }));
    assert.equal(api.cwDismissalCoversEvidence(watched, 0), true);
    api.undismissCw(watched);
    assert.equal(api.cwDismissalCoversEvidence(watched, 0), false);
    assert.equal(api.cwDismissalCoversEvidence(hidden, 0), true);
  }
});

const freshAt = () => new Date(Date.now() + 60_000).toISOString();

for (const source of [undefined, "trakt", "simkl"] as const) {
  test(`dismissed ${source ?? "library"} progress stays hidden until newer playback arrives`, () => {
    const h = harness();
    const value = item(source);
    h.api.dismissCw(value, null);
    assert.equal(h.api.isCwDismissed(value), true);
    assert.equal(
      h.api.isCwDismissed({ ...value, state: { ...value.state!, timeOffset: 205 } }),
      true,
    );
    assert.equal(
      h.api.isCwDismissed({ ...value, state: { ...value.state!, timeOffset: 300 } }),
      true,
      "a larger stale ratio without new activity must not lift the dismissal",
    );
    assert.equal(
      h.api.isCwDismissed({
        ...value,
        state: { ...value.state!, timeOffset: 300, lastWatched: freshAt() },
      }),
      false,
    );
  });
}

test("a mapped PMDB entry inherits the old TMDB dismissal", () => {
  const h = harness(
    JSON.stringify({
      "tmdb:tv:1396": { t: Date.now(), v: "tmdb:tv:1396:1:2", s: 1, e: 2, p: 0.2 },
    }),
  );
  const mapped: LibraryItem = {
    ...item("publicmetadb"),
    altIds: ["tmdb:tv:1396"],
  };
  assert.equal(h.api.isCwDismissed(mapped), true);
  assert.equal(
    h.api.isCwDismissed({ ...mapped, state: { ...mapped.state!, timeOffset: 600 } }),
    true,
    "a stale larger ratio does not lift the old dismissal",
  );
  assert.equal(
    h.api.isCwDismissed({
      ...mapped,
      state: { ...mapped.state!, timeOffset: 600, lastWatched: freshAt() },
    }),
    false,
    "newer playback lifts the old dismissal",
  );
});

test("dismissing a mapped entry also covers its alias", () => {
  const h = harness();
  const mapped: LibraryItem = {
    ...item("publicmetadb"),
    altIds: ["tmdb:tv:1396"],
  };
  h.api.dismissCw(mapped, null);
  const alias: LibraryItem = {
    ...mapped,
    _id: "tmdb:tv:1396",
    altIds: undefined,
    state: { ...mapped.state!, video_id: "tmdb:tv:1396:1:2" },
  };
  const restored = harness(h.data.get("harbor.cw.dismissed.v1"));
  assert.equal(restored.api.isCwDismissed(alias), true);
  assert.equal(
    restored.api.isCwDismissed({
      ...alias,
      state: { ...alias.state!, timeOffset: 205 },
    }),
    true,
  );
  assert.equal(
    restored.api.isCwDismissed({
      ...alias,
      state: { ...alias.state!, timeOffset: 300 },
    }),
    true,
    "stale progress on the alias stays hidden",
  );
  assert.equal(
    restored.api.isCwDismissed({
      ...alias,
      state: { ...alias.state!, episode: 3, video_id: "tmdb:tv:1396:1:3" },
    }),
    true,
    "a derived later episode without newer activity stays hidden",
  );
  assert.equal(
    restored.api.isCwDismissed({
      ...alias,
      state: {
        ...alias.state!,
        episode: 3,
        video_id: "tmdb:tv:1396:1:3",
        lastWatched: freshAt(),
      },
    }),
    false,
    "newer playback on a later episode lifts the dismissal",
  );
});

test("a mapped movie dismissal lifts only when its alias gains newer playback", () => {
  const h = harness();
  const mapped: LibraryItem = {
    ...item("publicmetadb"),
    _id: "tt-movie",
    type: "movie",
    altIds: ["tmdb:movie:603"],
    state: { timeOffset: 200, duration: 1000 },
  };
  h.api.dismissCw(mapped, null);
  const alias: LibraryItem = { ...mapped, _id: "tmdb:movie:603", altIds: undefined };
  assert.equal(h.api.isCwDismissed(alias), true);
  assert.equal(
    h.api.isCwDismissed({
      ...alias,
      state: { ...alias.state!, timeOffset: 300 },
    }),
    true,
  );
  assert.equal(
    h.api.isCwDismissed({
      ...alias,
      state: { ...alias.state!, timeOffset: 300, lastWatched: freshAt() },
    }),
    false,
  );
});

test("fresh local resume overrides stale cloud recency for the same episode", () => {
  const h = harness();
  const value = item();
  h.api.dismissCw(value, null);
  h.setResume(value, 300, Date.now() + 1000);
  assert.equal(h.api.isCwDismissed(value), false);
});

test("library maintenance timestamps cannot resurrect unchanged dismissed progress", () => {
  const h = harness();
  const value = item();
  h.api.dismissCw(value, null);
  const refreshed = { ...value, _mtime: new Date(Date.now() + 60_000).toISOString() };
  assert.equal(h.api.isCwDismissed(refreshed), true);
  assert.equal(
    h.api.isCwDismissed({ ...refreshed, state: { ...value.state!, timeOffset: 300 } }),
    true,
  );
  assert.equal(
    h.api.isCwDismissed({
      ...value,
      state: { ...value.state!, timeOffset: 300, lastWatched: freshAt() },
    }),
    false,
  );
});

test("dismissing a stale source copy cannot lower the checkpoint", () => {
  const h = harness();
  const advanced = { ...item(), state: { ...item().state!, episode: 4, video_id: "tt-test:1:4" } };
  h.api.dismissCw(advanced, null);
  h.api.dismissCw(item("trakt"), null);
  assert.equal(h.api.isCwDismissed(advanced), true);
  assert.equal(h.api.isCwDismissed(item()), true);
  h.setResume(advanced, 100, Date.now() + 1000);
  assert.equal(h.api.isCwDismissed(advanced), false, "fresh playback can still restore it");
});

test("one dismissal hides entries whose server clock is ahead of the local clock", () => {
  const h = harness();
  const value = { ...item(), _mtime: new Date(Date.now() + 60_000).toISOString() };
  h.api.dismissCw(value, null);
  assert.equal(h.api.isCwDismissed(value), true);
});

test("a grouped dismissal covers a member whose provider clock is ahead", () => {
  const h = harness();
  const library = item();
  const simkl = {
    ...item("simkl"),
    state: { ...item().state!, lastWatched: new Date(Date.now() + 60_000).toISOString() },
  };
  const grouped = { ...library, cwMembers: [library, simkl] } as LibraryItem & {
    cwMembers: LibraryItem[];
  };

  h.api.dismissCw(grouped, null);

  assert.equal(h.api.isCwDismissed(simkl), true);
});

test("a far-future provider timestamp cannot block a later rewatch", () => {
  const h = harness();
  const library = item();
  const simkl = {
    ...item("simkl"),
    state: { ...item().state!, lastWatched: new Date(Date.now() + 2 * 864e5).toISOString() },
  };
  const grouped = { ...library, cwMembers: [library, simkl] } as LibraryItem & {
    cwMembers: LibraryItem[];
  };

  h.api.dismissCw(grouped, null);

  const rewatch = { ...library, state: { ...library.state!, timeOffset: 300 } };
  h.setResume(rewatch, 300, Date.now() + 10 * 60_000);
  assert.equal(
    h.api.isCwDismissed(rewatch),
    false,
    "progress after the skew tolerance is not swallowed by the provider's clock",
  );
});

function aheadMovie(minutesAhead: number, external?: "trakt" | "simkl"): LibraryItem {
  const at = new Date(Date.now() + minutesAhead * 60_000).toISOString();
  return {
    _id: "tt-movie-ahead",
    type: "movie",
    name: "Ahead",
    removed: false,
    temp: false,
    external,
    _mtime: at,
    state: { timeOffset: 300_000, duration: 7_500_000, lastWatched: at },
  };
}

test("a movie paused beyond the skew tolerance stays dismissed, also after a reload", () => {
  const h = harness();
  const movie = aheadMovie(10);
  h.api.dismissCw(movie, null);
  assert.equal(h.api.isCwDismissed(movie), true);
  const reloaded = harness(h.data.get("harbor.cw.dismissed.v1"));
  assert.equal(reloaded.api.isCwDismissed(movie), true);
});

test("a grouped card whose member is paused beyond the skew tolerance stays dismissed", () => {
  const h = harness();
  const library = aheadMovie(0);
  const trakt = aheadMovie(60, "trakt");
  const grouped = { ...library, cwMembers: [library, trakt] } as LibraryItem & {
    cwMembers: LibraryItem[];
  };
  h.api.dismissCw(grouped, null);
  assert.equal(h.api.isCwDismissed(trakt), true);
  assert.equal(h.api.isCwDismissed(library), true);
});

test("playback after a far-ahead dismissal still brings the movie back", () => {
  const h = harness();
  const movie = aheadMovie(10);
  h.api.dismissCw(movie, null);
  const later = new Date(Date.now() + 20 * 60_000).toISOString();
  assert.equal(
    h.api.isCwDismissed({ ...movie, state: { ...movie.state!, lastWatched: later } }),
    false,
  );
});

test("an older tracker episode cannot undo dismissal; a later episode needs newer playback", () => {
  const h = harness();
  const current = item("simkl");
  h.api.dismissCw(current, null);
  const older = { ...current, state: { ...current.state!, episode: 1, video_id: "tt-test:1:1" } };
  assert.equal(h.api.isCwDismissed(older), true);
  const later = { ...current, state: { ...current.state!, episode: 3, video_id: "tt-test:1:3" } };
  assert.equal(h.api.isCwDismissed(later), true);
  assert.equal(
    h.api.isCwDismissed({
      ...later,
      state: { ...later.state!, lastWatched: freshAt() },
    }),
    false,
  );
  h.setResume(older, 100, Date.now() + 1000);
  assert.equal(h.api.isCwDismissed(older), false);
});

test("external dismissal clears resume and persists its dismissal", () => {
  const h = harness();
  const value = item("simkl");
  h.setResume(value, 400, Date.now() - 1000);
  h.api.dismissCw(value, null);
  assert.equal(h.resume.size, 0);
  const saved = h.data.get("harbor.cw.dismissed.v1")!;
  const record = JSON.parse(saved)[value._id];
  assert.ok(typeof record === "number" ? record > 0 : record.t > 0);
  const reloaded = harness(saved);
  assert.equal(reloaded.api.isCwDismissed(value), true);
  assert.equal(
    reloaded.api.isCwDismissed({ ...value, state: { ...value.state!, timeOffset: 600 } }),
    true,
    "a stale ratio without new activity stays hidden after reload",
  );
  assert.equal(
    reloaded.api.isCwDismissed({
      ...value,
      state: { ...value.state!, timeOffset: 600, lastWatched: freshAt() },
    }),
    false,
  );
});

test("legacy dismissal records stay readable and require newer activity to lift", () => {
  const h = harness(JSON.stringify({ "tt-test": { t: Date.now(), v: "tt-test:1:2" } }));
  assert.equal(h.api.isCwDismissed(item()), true);
  const value = item();
  value.state = { ...value.state!, episode: 3, video_id: "tt-test:1:3" };
  assert.equal(h.api.isCwDismissed(value), true);
  assert.equal(
    h.api.isCwDismissed({
      ...value,
      state: { ...value.state!, lastWatched: freshAt() },
    }),
    false,
  );
});

// Keep the real hook's stored advancement results across renders. Episode fetching
// is deliberately idle: dismissing a visible card must not wait for another fetch.
function advanceHarness(
  api: typeof import("../src/lib/cw-dismiss"),
  advanced: Map<string, LibraryItem>,
  extra: LibraryItem[],
) {
  const state = [
    {
      privacyOwner: null,
      profileId: null,
      stremioSourceId: null,
      stremioAuthKey: null,
      traktIdentity: "|",
      nuvioSlot: 1,
      nuvioAccountId: null,
      accountProvider: undefined,
      tmdbKey: "",
      sources: "00000",
      simklSession: null,
      simklEnabled: false,
    },
    advanced,
    extra,
    new Set<string>(),
    new Set<string>(),
    0,
  ];
  let slot = 0;
  const mocks: Record<string, unknown> = {
    "@/lib/profiles": {
      useProfiles: () => ({ activeProfile: null, profiles: [] }),
      stremioSourceProfileId: () => null,
    },
    "@/lib/auth": { readActiveStremioAuthKey: () => null },
    "@/lib/active-profile-id": { getNuvioActiveSlot: () => 1 },
    "@/lib/nuvio/nuvio-client": { getNuvioAccountId: () => null },
    "@/lib/cw-display-snapshot": {
      cwDisplayOwnerKey: () => "dismiss-harness",
      cwEpisodeListScope: () => "dismiss-harness",
      restoreCwDisplaySnapshot: () => ({ advanced: new Map(), removed: new Set(), extra: [] }),
      saveCwDisplaySnapshot: () => {},
    },
    react: {
      useState: () => [state[slot++], () => {}],
      useRef: (current: unknown) => ({ current }),
      useMemo: (fn: () => unknown) => fn(),
      useEffect: () => {},
      useSyncExternalStore: () => null,
    },
    "@/lib/cw-dismiss": api,
    "@/lib/settings": {
      useSettings: () => ({ settings: { cwHideCaughtUp: false, cwSources: { simkl: false } } }),
    },
    "@/lib/watched-threshold": { watchedThreshold: () => 85, watchedThresholdForId: () => 85 },
    "@/lib/providers/jikan": { franchiseDedupKey: (name: string) => name.toLowerCase() },
    "@/lib/cw-anime-identity": {
      dedupeAnimeCw: dedupeWithSameIdentity,
      cwAnimeIdentityKey: (...args: any[]) => animeIdentityHelpers().cwAnimeIdentityKey(...args),
      cwWarmIdentityKey: (item: any) => JSON.stringify(item),
    },
    "@/lib/cw-dedupe": { dedupeCwItems },
    "@/lib/cw-order": { sortCwFinal: (items: LibraryItem[]) => items },
    "@/lib/cw-next-display": { cwNextDisplayCoords },
    "@/lib/stremio": {
      isAnimeCwItem: (item: LibraryItem) => /^(kitsu|mal|anilist|anidb):/.test(item._id),
      isCwMember: () => true,
      isCwDisplayReady: () => true,
      resolvedEpisodeCoords: (item: LibraryItem) => realEpisodeCoords(item),
    },
  };
  const output = ts.transpileModule(read("src/views/home/hooks/use-cw-advance.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", output)(
    (name: string) => mocks[name] ?? {},
    module,
    module.exports,
  );
  const hook = (module.exports as typeof import("../src/views/home/hooks/use-cw-advance"))
    .useCwAdvance;
  return (items: LibraryItem[]) => {
    slot = 0;
    return hook(items, "", true);
  };
}

test("dismissing a deduped anime card hides every source and clears its progress", () => {
  const h = harness();
  const mal: LibraryItem = {
    ...item("simkl"),
    _id: "mal:101",
    state: { ...item().state!, video_id: "mal:101:1:2" },
  };
  const sameIdLater: LibraryItem = {
    ...item("trakt"),
    _id: "mal:101",
    state: { ...item().state!, video_id: "mal:101:1:4", episode: 4 },
  };
  const [groupedRaw] = dedupeWithSameIdentity([mal, sameIdLater]);
  const grouped = groupedRaw as LibraryItem & { cwMembers?: LibraryItem[] };
  assert.equal(grouped.cwMembers?.length, 2);
  h.setResume(mal, 400, Date.now());
  h.setResume(sameIdLater, 700, Date.now());
  const displayed = {
    ...grouped,
    upNext: true,
    state: { ...grouped.state!, video_id: "mal:101:1:5", episode: 5, timeOffset: 0 },
  };
  h.api.dismissCw(displayed, "auth");
  assert.equal(h.api.isCwDismissed(mal), true);
  assert.equal(h.api.isCwDismissed(sameIdLater), true);
  assert.equal(
    h.api.isCwDismissed(displayed),
    true,
    "the visible up-next checkpoint is suppressed immediately",
  );
  assert.equal(h.resume.size, 0, "grouped dismissal clears each source's saved position");
  assert.equal(
    h.cloudWrites.length,
    0,
    "tracker-only groups do not write the Stremio cloud record",
  );
  const records = JSON.parse(h.data.get("harbor.cw.dismissed.v1")!);
  for (const key of [
    "group|simkl|mal%3A101|mal%3A101%3A1%3A2|1|2",
    "group|trakt|mal%3A101|mal%3A101%3A1%3A4|1|4",
    "group|simkl|mal%3A101|mal%3A101%3A1%3A5|1|5",
  ]) {
    const record = records[key];
    assert.ok(typeof record === "number" ? record > 0 : record?.t > 0, key);
  }
  assert.equal(
    h.api.isCwDismissed({
      ...displayed,
      state: { ...displayed.state!, episode: 6, video_id: "mal:101:1:6" },
    }),
    true,
    "a derived later episode without newer activity stays hidden",
  );
  h.setResume(mal, 500, Date.now() + 1000);
  assert.equal(
    h.api.isCwDismissed(mal),
    false,
    "fresh activity on the dismissed checkpoint resurfaces it",
  );
});

test("a grouped dismissal writes the Stremio library checkpoint once for a mixed group", () => {
  const h = harness();
  const library: LibraryItem = {
    ...item(),
    _id: "tt100",
    external: undefined,
    state: { ...item().state!, season: 1, episode: 3, video_id: "tt100:1:3" },
  };
  const tracker: LibraryItem = {
    ...item("simkl"),
    _id: "mal:101",
    state: { ...item().state!, season: 1, episode: 3, video_id: "mal:101:1:3" },
  };
  const grouped = {
    ...library,
    cwMembers: [library, tracker],
  } as LibraryItem & { cwMembers: LibraryItem[] };
  h.setResume(library, 900, Date.now());
  h.setResume(tracker, 900, Date.now());

  h.api.dismissCw(grouped, "auth");

  assert.equal(h.resume.size, 0);
  assert.equal(h.cloudWrites.length, 1);
  const [, cleared] = h.cloudWrites[0] as [string, LibraryItem];
  assert.equal(cleared._id, "tt100");
  assert.equal(cleared.state?.video_id, "tt100:1:3");
});

test("a grouped dismissal clears local Continue Watching for local members", () => {
  const h = harness();
  const local: LibraryItem = {
    ...item(),
    _id: "download:1",
    local: true,
    external: undefined,
  };
  const grouped = { ...local, cwMembers: [local] } as LibraryItem & {
    cwMembers: LibraryItem[];
  };

  h.api.dismissCw(grouped, null);

  assert.deepEqual(
    h.localClears.map(([id]) => id),
    ["download:1"],
  );
});

test("a grouped dismissal removes Nuvio progress and local rows for Nuvio members", () => {
  const h = harness(undefined, undefined, { nuvio: true });
  const nuvio: LibraryItem = {
    ...item(),
    _id: "tt100",
    external: "nuvio",
    state: { ...item().state!, season: 1, episode: 3, video_id: "tt100:1:3" },
  };
  const grouped = { ...nuvio, cwMembers: [nuvio] } as LibraryItem & {
    cwMembers: LibraryItem[];
  };

  h.api.dismissCw(grouped, "auth");

  assert.equal(h.nuvioDeletes.length, 1);
  assert.deepEqual(h.nuvioDeletes[0].slice(0, 2), [0, "tt100"]);
  assert.equal(h.localClears.length, 2, "owner-scoped and current local rows are cleared");
});

test("a grouped dismissal keeps an earlier stale checkpoint hidden", () => {
  const h = harness();
  const early: LibraryItem = {
    ...item("simkl"),
    _id: "mal:101",
    state: { ...item().state!, video_id: "mal:101:1:2" },
  };
  const later: LibraryItem = {
    ...item("trakt"),
    _id: "mal:101",
    state: { ...item().state!, video_id: "mal:101:1:4", episode: 4 },
  };
  const [groupedRaw] = dedupeWithSameIdentity([later, early]);
  const grouped = groupedRaw as LibraryItem & { cwMembers?: LibraryItem[] };
  const displayed = {
    ...grouped,
    upNext: true,
    state: { ...grouped.state!, video_id: "mal:101:1:5", episode: 5, timeOffset: 0 },
  };
  h.api.dismissCw(displayed, "auth");
  const stale = {
    ...early,
    state: { ...early.state!, video_id: "mal:101:01:2" },
  };
  assert.equal(
    h.api.isCwDismissed(stale),
    true,
    "an earlier episode with a different video id stays hidden",
  );
  assert.equal(
    h.api.isCwDismissed({
      ...early,
      state: { ...early.state!, video_id: "mal:101:1:6", episode: 6 },
    }),
    true,
    "a later episode without newer activity stays hidden",
  );
  assert.equal(
    h.api.isCwDismissed({
      ...early,
      state: {
        ...early.state!,
        video_id: "mal:101:1:6",
        episode: 6,
        lastWatched: freshAt(),
      },
    }),
    false,
    "newer playback on a later episode lifts the dismissal",
  );
});

test("grouped source checkpoints survive reload without crossing local, library, or tracker sources", () => {
  const h = harness();
  const local: LibraryItem = {
    ...item(),
    _id: "mal:101",
    local: true,
    state: { ...item().state!, video_id: "mal:101:1:2" },
  };
  const library: LibraryItem = {
    ...item(),
    _id: "mal:101",
    local: false,
    state: { ...item().state!, video_id: "mal:101:01:2" },
  };
  const group = { ...library, cwMembers: [local, library] } as LibraryItem & {
    cwMembers: LibraryItem[];
  };
  h.api.dismissCw(group, null);
  const reloaded = harness(h.data.get("harbor.cw.dismissed.v1"));
  assert.equal(reloaded.api.isCwDismissed(local), true);
  assert.equal(reloaded.api.isCwDismissed(library), true);
  assert.equal(
    reloaded.api.isCwDismissed({ ...library, external: "simkl" }),
    false,
    "a source without an observed checkpoint stays visible",
  );
});

test("a stale copy of the same show is collapsed to the current episode", () => {
  const h = harness();
  const stale: LibraryItem = {
    ...item(),
    _id: "tt-old",
    state: { ...item().state!, season: 2, episode: 1, video_id: "tt-old:2:1" },
  };
  const current: LibraryItem = {
    ...item(),
    _id: "tt-new",
    name: "Test Season 3",
    state: { ...item().state!, season: 3, episode: 7, video_id: "tt-new:3:7" },
  };
  const render = advanceHarness(h.api, new Map(), []);
  assert.deepEqual(
    render([stale, current]).map((i) => [i._id, i.state?.season, i.state?.episode]),
    [["tt-new", 3, 7]],
  );
});

for (const kind of ["advanced", "resurfaced"] as const) {
  test(`dismissing the ${kind} up-next card hides the displayed episode immediately`, () => {
    let updates = 0;
    const h = harness(undefined, () => updates++);
    const previous = item();
    const visible: LibraryItem = {
      ...previous,
      upNext: true,
      state: { ...previous.state!, episode: 3, video_id: "tt-test:1:3", timeOffset: 0 },
    };
    const advanced = new Map<string, LibraryItem>();
    const extra: LibraryItem[] = [];
    if (kind === "advanced") advanced.set(visible._id, visible);
    else extra.push(visible);
    const render = advanceHarness(h.api, advanced, extra);
    const inputs = kind === "advanced" ? [previous] : [];
    assert.deepEqual(render(inputs), [visible]);

    h.api.dismissCw(visible, null);
    assert.equal(h.api.isCwDismissed(previous), true, "an older source cannot undo the dismissal");
    assert.deepEqual(render(inputs), [], "stored display results must respect dismissal");
    assert.ok(updates > 0, "the row subscribes to dismissal changes");

    h.setResume(visible, 100, Date.now() + 1000);
    assert.deepEqual(render(inputs), [visible], "new playback can restore the same episode");
    h.api.dismissCw(visible, null);
    const newer = { ...visible, state: { ...visible.state!, episode: 4, video_id: "tt-test:1:4" } };
    if (kind === "advanced") advanced.set(newer._id, newer);
    else extra[0] = newer;
    assert.deepEqual(render(inputs), [], "a derived later episode stays hidden");
    const watchedNewer = {
      ...newer,
      state: { ...newer.state!, lastWatched: freshAt() },
    };
    if (kind === "advanced") advanced.set(newer._id, watchedNewer);
    else extra[0] = watchedNewer;
    assert.deepEqual(render(inputs), [watchedNewer], "newer playback is not permanently hidden");
  });
}

test("external backfills preserve dismissals and save true remote progress only when newer", async () => {
  for (const provider of ["trakt", "simkl"]) {
    const source = read(`src/lib/${provider}/playback.ts`);
    let dismissed = true;
    let existing: { ms: number; t: number } | undefined;
    const writes: unknown[][] = [];
    const session = {};
    const remoteTime = Date.parse("2026-09-13T10:00:00Z");
    const mocks: Record<string, unknown> = {
      "./stremio-item-lock": { withItemLock: (_id: string, run: () => Promise<unknown>) => run() },
      "@/lib/watched-threshold": { watchedThresholdForId: () => 85 },
      "./session": { getSession: () => session },
      "./ids": simklIds,
      "./client": {
        [`${provider}Request`]: async () => [
          {
            progress: 45,
            paused_at: new Date(remoteTime).toISOString(),
            movie: { title: "Fixture", ids: { imdb: "tt123456" } },
          },
        ],
      },
      "@/lib/cw-dismiss": { isCwDismissed: () => dismissed },
      "@/lib/resume": {
        readResumeEntry: () => existing,
        saveResumeMs: (...args: unknown[]) => writes.push(args),
        saveResumeBatch: (entries: any[]) =>
          entries.forEach((e) =>
            writes.push([e.id, e.ms, e.season, e.episode, undefined, e.pct, e.source]),
          ),
      },
      "@/lib/providers/anizip": {
        aniZipByMal: async () => null,
        aniZipByKitsu: async () => null,
        aniZipByAnilist: async () => null,
        aniZipByAnidb: async () => null,
      },
      "./list-status": {
        loadSimklProgress: async () => ({ completedSeries: [] }),
      },
    };
    const module = { exports: {} as Record<string, () => Promise<LibraryItem[]>> };
    const output = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    new Function("require", "module", "exports", output)(
      (name: string) => {
        assert.ok(Object.hasOwn(mocks, name));
        return mocks[name];
      },
      module,
      module.exports,
    );
    const fetchItems =
      module.exports[provider === "trakt" ? "fetchTraktPlaybackItems" : "fetchSimklPlaybackItems"];
    await fetchItems();
    assert.equal(writes.length, 0, `${provider}: dismissed progress must not be backfilled`);
    dismissed = false;
    existing = { ms: 1000, t: remoteTime + 1000 };
    await fetchItems();
    assert.equal(writes.length, 0, `${provider}: preserve newer local progress`);
    existing = { ms: 1000, t: remoteTime - 1000 };
    await fetchItems();
    assert.equal(writes.length, 1);
    assert.equal(writes[0][5], 0.45);
    assert.equal(writes[0][6], provider);
  }
});

test("source toggles preserve the shared-profile protection on desktop and mobile", () => {
  for (const path of ["src/views/home.tsx", "src/views/mobile/mobile-cw-row.tsx"]) {
    assert.match(
      read(path),
      /!hideSharedCw\s*&&\s*\(settings\.cwSources\.trakt\s*\|\|\s*settings\.cwSources\.simkl\s*\|\|\s*settings\.cwSources\.publicmetadb\)/,
    );
  }
});

test("episode artwork is opt-in and changing candidates retries the first image", () => {
  assert.match(read("src/lib/settings/defaults.ts"), /cwPreferEpisodeStill: false/);
  const card = read("src/components/continue-card.tsx");
  assert.match(card, /upNext \|\| !settings\.cwPreferEpisodeStill/);
  assert.match(card, /if \(still && !seen\.has\(still\)\) out\.splice\(thumb \? 1 : 0, 0, still\)/);
  assert.match(card, /setImgIdx\(0\);\s*\}, \[candidates\]\)/);
});

test("private-store migration preserves old dismissals only for profiles that existed at upgrade", () => {
  const h = harness(
    JSON.stringify({ "tt-test": { t: Date.now(), v: "tt-test:1:2", s: 1, e: 2, p: 0.2 } }),
  );
  h.data.set("harbor.profiles.v1", JSON.stringify({ profiles: [{ id: "alice" }, { id: "bob" }] }));
  h.setPrivateProfile("alice");
  assert.equal(h.api.isCwDismissed(item()), true);
  h.setPrivateProfile("bob");
  assert.equal(h.api.isCwDismissed(item()), true);
  h.setPrivateProfile("new-profile");
  assert.equal(h.api.isCwDismissed(item()), false);
  const advanced = { ...item(), state: { ...item().state!, episode: 3, video_id: "tt-test:1:3" } };
  h.setPrivateProfile("alice");
  assert.equal(
    h.api.isCwDismissed(advanced),
    true,
    "migrated dismissals also stay ahead of derived later episodes",
  );
  assert.equal(
    h.api.isCwDismissed({
      ...advanced,
      state: { ...advanced.state!, lastWatched: freshAt() },
    }),
    false,
    "migrated dismissals lift on genuinely newer playback",
  );
});

test("each Continue Watching filter reads its own profile and follows checkpoint changes", () => {
  const h = harness(JSON.stringify({ "tt-test": Date.now() }));
  h.data.set("harbor.profiles.v1", JSON.stringify({ profiles: [{ id: "alice" }] }));
  const rows = [item(), { ...item(), _id: "another" }];
  for (const id of ["alice", "new-profile", "alice"]) {
    h.setPrivateProfile(id);
    const filtered = h.api.withoutDismissed(rows);
    assert.deepEqual(
      filtered,
      rows.filter((entry) => !h.api.isCwDismissed(entry)),
    );
    assert.equal(filtered.length, id === "alice" ? 1 : 2);
    assert.equal(rows.length, 2);
  }
});

test("migration leaves existing private choices intact, including an empty store", () => {
  const h = harness(JSON.stringify({ "tt-test": Date.now() }));
  h.data.set("harbor.profiles.v1", JSON.stringify({ profiles: [{ id: "alice" }] }));
  h.data.set("harbor.cw.dismissed.private.v1.alice", "{}");
  h.setPrivateProfile("alice");
  assert.equal(h.api.isCwDismissed(item()), false);
  assert.equal(h.data.get("harbor.cw.dismissed.private.v1.alice"), "{}");
});

test("legacy Simkl-only dismissals migrate before the shared store consumes them", () => {
  const h = harness();
  h.data.set("harbor.profiles.v1", JSON.stringify({ profiles: [{ id: "alice" }] }));
  h.data.set("harbor.cw.dismissed.simkl", JSON.stringify(["tt-test"]));
  assert.equal(h.api.isCwDismissed(item("simkl")), true);
  h.setPrivateProfile("alice");
  assert.equal(h.api.isCwDismissed(item("simkl")), true);
});

test("signed-out individual dismissal clears the local card without cloud writes", () => {
  const h = harness();
  const local = { ...item(), _id: "tt100", local: true, external: undefined };
  h.api.dismissCw(local, null);
  assert.deepEqual(
    h.localClears.map(([id]) => id),
    ["tt100"],
  );
  assert.equal(h.cloudWrites.length, 0);
});
