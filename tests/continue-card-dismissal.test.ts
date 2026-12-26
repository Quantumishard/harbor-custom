import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as playbackHistorySource from "../src/lib/player/playback-history-source";
import { CLOUD_OK, resolvedEpisodeCoords as realEpisodeCoords } from "../src/lib/stremio.ts";

/** `held`: the titles that the Stremio account has. */
function harness(held: any[] = [entry()]) {
  const data = new Map<string, string>();
  const writes: any[] = [];
  let failKey = "";
  let online = true;
  let heldAuth = "";
  let releaseHeld: (() => void) | undefined;
  let clearProviderProgress = false;
  let cwSources = { trakt: false, simkl: false, publicmetadb: false };
  const providerCalls: any[] = [];
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, value: string) {
      if (key === failKey) throw new Error("Storage unavailable");
      data.set(key, value);
    },
    removeItem: (key: string) => data.delete(key),
  };
  const cache = new Map<string, any>();
  const load = (name: string): any => {
    const file = name.replace(/^@\/lib\//, "").replace(/^\.\//, "");
    if (cache.has(file)) return cache.get(file);
    if (file === "react") return { useSyncExternalStore() {} };
    if (file.startsWith("@tauri-apps/"))
      return {
        invoke: async () => {},
        isTauri: () => false,
        fetch: async () => {
          throw new Error(`Unexpected live request: ${file}`);
        },
      };
    if (file.startsWith("@noble/hashes/"))
      return name.endsWith("/sha256")
        ? { sha256: (input: Uint8Array) => input }
        : { bytesToHex: (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16)).join("") };
    if (file === "feed/external-cw") return { removeExternalCwItem: () => {} };
    if (file === "settings/load")
      return {
        loadStoredSettings: () => ({
          cwClearProviderProgress: clearProviderProgress,
          cwSources: { library: true, local: true, ...cwSources },
        }),
      };
    if (file === "cw-provider-dismiss")
      return {
        clearProviderPlayback: async (item: unknown, providers: string[]) => {
          providerCalls.push({ item, providers });
          return { failed: [] };
        },
      };
    if (file === "nuvio/nuvio-client")
      return { getNuvioAccountId: () => null, isNuvioProviderActive: () => false };
    if (file === "nuvio/nuvio-sync")
      return {
        isNuvioProviderActive: () => false,
        resolveNuvioProfileIndex: () => 1,
        deleteWatchProgressFromNuvio: async () => {},
        dismissNextUpInNuvioCloud: async () => {},
      };
    if (file === "stremio")
      return {
        CLOUD_OK,
        episodeFromVideoId: (id?: string) => {
          const match = id?.match(/:(\d+):(\d+)$/);
          return match ? { season: +match[1], episode: +match[2] } : null;
        },
        resolvedEpisodeCoords: (item: any) => realEpisodeCoords(item),
        libraryPut: async (auth: string, item: any) => {
          if (auth === heldAuth) {
            heldAuth = "";
            await new Promise<void>((resolve) => {
              releaseHeld = resolve;
            });
          }
          if (!online) throw new Error("Offline");
          writes.push({ auth, item });
        },
        libraryGetOneStrict: async (_auth: string, id: string) => {
          if (!online) throw new Error("Offline");
          return held.find((item) => item._id === id) ?? null;
        },
      };
    if (file === "stremio-session") return { stremioSignIns: () => [] };
    if (file === "storage-recovery")
      return {
        setItemWithRecovery: (key: string, value: string) => {
          storage.setItem(key, value);
          return true;
        },
        setItemOrThrow: (key: string, value: string) => storage.setItem(key, value),
        persistCritical() {},
      };
    if (file === "player/playback-history-source") return playbackHistorySource;
    const mod = { exports: {} };
    cache.set(file, mod.exports);
    const output = ts.transpileModule(
      readFileSync(new URL(`../src/lib/${file}.ts`, import.meta.url), "utf8"),
      {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      },
    ).outputText;
    new Function("require", "module", "exports", "localStorage", "window", output)(
      load,
      mod,
      mod.exports,
      storage,
      undefined,
    );
    return mod.exports;
  };
  return {
    data,
    writes,
    load,
    providerCalls,
    set clearProviderProgress(value: boolean) {
      clearProviderProgress = value;
    },
    set cwSources(value: { trakt: boolean; simkl: boolean; publicmetadb: boolean }) {
      cwSources = value;
    },
    set failure(key: string) {
      failKey = key;
    },
    set online(value: boolean) {
      online = value;
    },
    set holdAuth(value: string) {
      heldAuth = value;
    },
    release() {
      releaseHeld?.();
    },
  };
}

const entry = () => ({
  _id: "older-b",
  type: "series",
  name: "Older B",
  removed: false,
  temp: false,
  state: { video_id: "older-b:2:3", season: 2, episode: 3, timeOffset: 90000, duration: 600000 },
  _mtime: "2026-09-14T00:00:00Z",
});

test("acknowledged dismissal preserves other episodes/history and survives a fresh catalog rebuild", async () => {
  const h = harness();
  const resume = {
    "older-b|s2e3": { ms: 90000, t: 2 },
    "older-b|s2e4": { ms: 22000, t: 3 },
    newestA: { ms: 30000, t: 4 },
  };
  h.data.set("harbor.resume", JSON.stringify(resume));
  h.data.set("harbor.playback-history.v1", "unchanged-actual-playback");
  const cw = h.load("cw-dismiss");
  const result = await cw.dismissCw(entry(), "fixture-auth", { acknowledged: true });
  assert.deepEqual(result, { sync: "synced" });
  assert.equal(cw.isCwDismissed(entry()), true);
  assert.deepEqual(JSON.parse(h.data.get("harbor.resume")!), {
    "older-b|s2e4": resume["older-b|s2e4"],
    newestA: resume.newestA,
  });
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].item.state.timeOffset, 0);
  assert.equal(h.writes[0].item.removed, false);
  assert.equal(h.data.get("harbor.playback-history.v1"), "unchanged-actual-playback");
  const fresh = harness();
  h.data.forEach((value, key) => fresh.data.set(key, value));
  assert.equal(fresh.load("cw-dismiss").isCwDismissed(entry()), true);
});

test("external dismissal keeps official local resume clearing without writing to a provider", async () => {
  const h = harness();
  h.data.set("harbor.resume", '{"older-b|s2e3":{"ms":90000,"t":2}}');
  const result = await h
    .load("cw-dismiss")
    .dismissCw({ ...entry(), external: "trakt" }, "fixture-auth", { acknowledged: true });
  assert.deepEqual(result, { sync: "not-required" });
  assert.equal(h.writes.length, 0);
  assert.deepEqual(JSON.parse(h.data.get("harbor.resume")!), {});
});

test("the master toggle clears provider playback even when no provider feeds the row", async () => {
  const h = harness();
  h.clearProviderProgress = true;
  h.cwSources = { trakt: false, simkl: false, publicmetadb: false };
  const item = {
    ...entry(),
    external: "trakt",
    providerPlaybackIds: { trakt: "playback-42" },
  };
  const result = await h.load("cw-dismiss").dismissCw(item, "fixture-auth", { acknowledged: true });
  assert.deepEqual(result, { sync: "not-required" });
  assert.equal(h.providerCalls.length, 1);
  assert.deepEqual(h.providerCalls[0].providers, ["trakt", "simkl", "publicmetadb"]);
  assert.deepEqual(h.providerCalls[0].item.providerPlaybackIds, { trakt: "playback-42" });
});

test("a deduped card clears the playback id belonging to each provider member", async () => {
  const h = harness();
  h.clearProviderProgress = true;
  h.cwSources = { trakt: false, simkl: false, publicmetadb: false };
  const item = {
    ...entry(),
    external: "simkl",
    providerPlaybackIds: { simkl: "simkl-playback" },
    cwMembers: [
      {
        ...entry(),
        external: "trakt",
        providerPlaybackIds: { trakt: "trakt-playback" },
      },
      {
        ...entry(),
        external: "publicmetadb",
        providerPlaybackIds: { publicmetadb: "pmdb-resume" },
      },
      {
        ...entry(),
        external: "trakt",
        state: { ...entry().state, season: 2, episode: 4, video_id: "older-b:2:4" },
        providerPlaybackIds: { trakt: "stale-trakt-playback" },
      },
    ],
  };
  const result = await h.load("cw-dismiss").dismissCw(item, "fixture-auth", { acknowledged: true });
  assert.deepEqual(result, { sync: "not-required" });
  assert.equal(h.providerCalls.length, 3);
  assert.deepEqual(
    h.providerCalls.map((call) => call.providers),
    [["trakt"], ["simkl"], ["publicmetadb"]],
  );
  assert.deepEqual(
    h.providerCalls.map((call) => call.item.providerPlaybackIds),
    [{ trakt: "trakt-playback" }, { simkl: "simkl-playback" }, { publicmetadb: "pmdb-resume" }],
  );
});

test("a stale provider member cannot authorize clearing another episode", async () => {
  const h = harness();
  h.clearProviderProgress = true;
  h.cwSources = { trakt: false, simkl: false, publicmetadb: false };
  const item = {
    ...entry(),
    cwMembers: [
      {
        ...entry(),
        external: "trakt",
        state: { ...entry().state, season: 2, episode: 4, video_id: "older-b:2:4" },
        providerPlaybackIds: { trakt: "stale-trakt-playback" },
      },
    ],
  };
  await h.load("cw-dismiss").dismissCw(item, "fixture-auth", { acknowledged: true });

  assert.deepEqual(
    h.providerCalls.map((call) => call.item.providerPlaybackIds),
    [undefined, undefined, undefined],
    "the visible card is passed instead, so the provider re-verifies the episode",
  );
});

test("acknowledged dismissal persists its timestamp without dead checkpoint fields and newer progress restores the card", async () => {
  const h = harness();
  await h.load("cw-dismiss").dismissCw(entry(), null, { acknowledged: true });
  const tombstone = JSON.parse(h.data.get("harbor.cw.dismissed.v1")!)["older-b"];
  assert.ok(typeof tombstone === "number" ? tombstone > 0 : tombstone.t > 0);
  if (typeof tombstone === "object") {
    assert.equal("v" in tombstone, false);
    assert.equal("s" in tombstone, false);
    assert.equal("e" in tombstone, false);
    assert.equal("p" in tombstone, false);
  }
  const fresh = harness();
  h.data.forEach((value, key) => fresh.data.set(key, value));
  const cw = fresh.load("cw-dismiss");
  assert.equal(cw.isCwDismissed(entry()), true);
  assert.equal(
    cw.isCwDismissed({ ...entry(), state: { ...entry().state, timeOffset: 180000 } }),
    true,
    "a larger stale offset without new activity stays dismissed",
  );
  assert.equal(
    cw.isCwDismissed({
      ...entry(),
      state: {
        ...entry().state,
        timeOffset: 180000,
        lastWatched: new Date(Date.now() + 60_000).toISOString(),
      },
    }),
    false,
    "newer playback restores the card",
  );
});

test("removing older B preserves the canonical global last actual playback A", async () => {
  const h = harness();
  const history = h.load("playback-history");
  const actor = history.capturePlaybackActor();
  const base = { actor, positionMs: 90000, durationMs: 600000, completed: false };
  assert.equal(
    history.recordActualPlayback({
      ...base,
      id: "session-b",
      playedAt: Date.now() - 1000,
      src: {
        url: "file:///fixture-b.mp4",
        meta: { id: "older-b", type: "series", name: "Older B" },
        episode: { season: 2, episode: 3 },
      },
    }),
    true,
  );
  assert.equal(
    history.recordActualPlayback({
      ...base,
      id: "session-a",
      playedAt: Date.now(),
      src: {
        url: "file:///fixture-a.mp4",
        meta: { id: "newest-a", type: "movie", name: "Newest A" },
      },
    }),
    true,
  );
  assert.equal(history.readLastActualPlayback()?.id, "session-a");
  await h.load("cw-dismiss").dismissCw(entry(), "fixture-auth", { acknowledged: true });
  assert.equal(history.readLastActualPlayback()?.id, "session-a");
  assert.equal(history.readLastActualPlayback()?.positionMs, 90000);
  assert.equal(history.readLastActualPlayback()?.src.meta.id, "newest-a");
});

test("failed dismissal persistence does not publish a memory-only tombstone or clear resume", async () => {
  const h = harness();
  h.data.set("harbor.resume", "original-resume");
  h.failure = "harbor.cw.dismissed.v1";
  const cw = h.load("cw-dismiss");
  await assert.rejects(
    async () => cw.dismissCw(entry(), "fixture-auth", { acknowledged: true }),
    /storage/i,
  );
  assert.equal(cw.isCwDismissed(entry()), false);
  assert.equal(h.data.get("harbor.resume"), "original-resume");
  assert.equal(h.writes.length, 0);
});

test("offline removal acknowledges durable queued synchronization, not a remote success", async () => {
  const h = harness();
  h.online = false;
  const result = await h
    .load("cw-dismiss")
    .dismissCw(entry(), "fixture-auth", { acknowledged: true });
  assert.deepEqual(result, { sync: "queued" });
  assert.equal(h.writes.length, 0);

  const restarted = harness();
  h.data.forEach((value, key) => restarted.data.set(key, value));
  await restarted.load("stremio-write-queue").flushWriteQueue();
  assert.equal(restarted.writes.length, 1);
  assert.equal(restarted.writes[0].item._id, "older-b");
  assert.equal(restarted.writes[0].item.state.timeOffset, 0);
});

test("a removal that the account takes at once needs no room in the storage", async () => {
  const h = harness();
  h.failure = "harbor.stremio.write-queue.v1";
  const result = await h
    .load("cw-dismiss")
    .dismissCw(entry(), "fixture-auth", { acknowledged: true });
  assert.deepEqual(result, { sync: "synced" });
  assert.equal(h.writes[0].item.state.timeOffset, 0);
});

test("a failed queue write reports partial dismissal instead of claiming pending synchronization is durable", async () => {
  const h = harness();
  h.online = false;
  h.failure = "harbor.stremio.write-queue.v1";
  await assert.rejects(
    async () => h.load("cw-dismiss").dismissCw(entry(), "fixture-auth", { acknowledged: true }),
    /sync/i,
  );
});

test("local and manual dismissal failures leave their previous canonical and cached entries intact", () => {
  const h = harness();
  const local = h.load("local-cw");
  local.saveLocalCw({
    id: "older-b",
    type: "movie",
    name: "Older B",
    positionMs: 90000,
    durationMs: 600000,
    t: 2,
  });
  const previous = h.data.get("harbor.localcw.v1");
  h.failure = "harbor.localcw.v1";
  assert.throws(() => local.clearLocalCw("older-b", { acknowledged: true }), /storage/i);
  assert.equal(local.localCwEntry("older-b")?.id, "older-b");
  assert.equal(h.data.get("harbor.localcw.v1"), previous);
  h.failure = "harbor.manualwatched.dismissed.v1";
  const manual = h.load("manual-watched");
  assert.throws(() => manual.dismissManualWatched("older-b", { acknowledged: true }), /storage/i);
  assert.equal(manual.isManualWatchedDismissed("older-b"), false);
});

test("a previous account's delayed queue write cannot replace the new account's pending dismissal for the same title", async () => {
  const h = harness();
  h.online = false;
  h.holdAuth = "fixture-account-a";
  const queue = h.load("stremio-write-queue");
  const old = queue.cloudLibraryPut("fixture-account-a", entry(), { acknowledged: true });
  await queue.cloudLibraryPut(
    "fixture-account-b",
    { ...entry(), state: { ...entry().state, timeOffset: 0, watched: "b" } },
    { acknowledged: true },
  );
  h.release();
  await old;
  const pending = JSON.parse(h.data.get("harbor.stremio.write-queue.v1")!);
  assert.equal(pending.length, 2);
  assert.equal(
    pending.find((value: any) => value.authKey === "fixture-account-b").item.state.timeOffset,
    0,
  );
  assert.equal(
    pending.find((value: any) => value.authKey === "fixture-account-b").item.state.watched,
    "b",
  );
});

test("an old successful request cannot delete a newer queued record with the same timestamp", async () => {
  const h = harness();
  const queue = h.load("stremio-write-queue");
  h.online = false;
  await queue.cloudLibraryPut("fixture-auth", entry());
  h.holdAuth = "fixture-auth";
  const old = queue.cloudLibraryPut("fixture-auth", entry(), { acknowledged: true });
  await queue.cloudLibraryPut(
    "fixture-auth",
    { ...entry(), state: { ...entry().state, watched: "newer-state" } },
    { acknowledged: true },
  );
  h.online = true;
  h.release();
  await old;
  const pending = JSON.parse(h.data.get("harbor.stremio.write-queue.v1")!);
  assert.deepEqual(
    pending.map((value: any) => value.item.state.watched),
    ["newer-state"],
  );
});

test("an old failure cannot resurrect a queue entry after the newer request completed", async () => {
  const h = harness();
  const queue = h.load("stremio-write-queue");
  h.holdAuth = "fixture-auth";
  const old = queue.cloudLibraryPut("fixture-auth", entry(), { acknowledged: true });
  await queue.cloudLibraryPut(
    "fixture-auth",
    { ...entry(), state: { ...entry().state, watched: "newer-state" } },
    { acknowledged: true },
  );
  h.online = false;
  h.release();
  await assert.rejects(old, /newer/i);
  assert.equal(h.data.get("harbor.stremio.write-queue.v1") ?? "[]", "[]");
});

test("repaired display proxy dismisses its real source only and stays dismissed after restart", async () => {
  const original = {
    ...entry(),
    _id: "mal:14719",
    name: "JoJo's Bizarre Adventure (2012)",
    state: {
      ...entry().state,
      season: 6,
      episode: 1,
      video_id: "kitsu:49847:1",
      timeOffset: 240_000,
      duration: 1_440_000,
      lastWatched: "2026-11-19T10:00:00Z",
    },
  };
  const h = harness([original]);
  const repaired = {
    ...original,
    _id: "kitsu:49847",
    cwRepairSourceId: original._id,
    cwMembers: [original],
  };
  const playbackHistory = "preserve-other-viewings";
  h.data.set("harbor.playback-history.v1", playbackHistory);
  const cw = h.load("cw-dismiss");
  const result = await cw.dismissCw(repaired, "fixture-auth", { acknowledged: true });
  assert.equal(result.sync, "synced");
  assert.equal(h.writes.length, 1, "only one genuine library source is cleared");
  assert.equal(h.writes[0].item._id, "mal:14719");
  assert.equal(h.writes[0].item.state.timeOffset, 0);
  assert.equal(h.data.get("harbor.playback-history.v1"), playbackHistory);
  assert.equal(cw.isCwDismissed(original), true);
  assert.equal(cw.isCwDismissed(repaired), true);

  const restarted = harness();
  h.data.forEach((value, key) => restarted.data.set(key, value));
  const loaded = restarted.load("cw-dismiss");
  assert.equal(loaded.isCwDismissed(original), true);
  assert.equal(loaded.isCwDismissed(repaired), true);
  // New activity after dismissal remains eligible: this must not block rewatches.
  const newProgress = {
    ...original,
    state: {
      ...original.state,
      timeOffset: 360_000,
      lastWatched: new Date(Date.now() + 60_000).toISOString(),
    },
  };
  assert.equal(loaded.isCwDismissed(newProgress), false);
});

test("when a real native sibling is merged, dismissal clears both genuine source records", async () => {
  const original = {
    ...entry(),
    _id: "mal:14719",
    state: { ...entry().state, season: 6, episode: 1, video_id: "kitsu:49847:1" },
  };
  const native = {
    ...entry(),
    _id: "kitsu:49847",
    state: { ...entry().state, season: 6, episode: 1, video_id: "kitsu:49847:1" },
  };
  const h = harness([original, native]);
  const repaired = {
    ...original,
    _id: "kitsu:49847",
    cwRepairSourceId: original._id,
    cwMembers: [original, native],
  };
  const result = await h
    .load("cw-dismiss")
    .dismissCw(repaired, "fixture-auth", { acknowledged: true });
  assert.equal(result.sync, "synced");
  assert.deepEqual(new Set(h.writes.map((w) => w.item._id)), new Set(["mal:14719", "kitsu:49847"]));
  assert.equal(h.writes.length, 2, "no third write for the synthetic display proxy");
});

test("nested franchise dismissal clears and marks the buried provider checkpoint", async () => {
  const h = harness();
  h.clearProviderProgress = true;
  h.cwSources = { trakt: true, simkl: false, publicmetadb: false };
  const local = { ...entry(), local: true };
  const tracker = {
    ...entry(),
    external: "trakt",
    providerPlaybackIds: { trakt: "provider-checkpoint-42" },
  };
  const native = { ...entry(), _id: "kitsu:49847", state: { ...entry().state } };
  const outer = {
    ...native,
    cwMembers: [{ ...local, cwMembers: [local, tracker] }, native],
  };
  const cw = h.load("cw-dismiss");
  await cw.dismissCw(outer, "fixture-auth", { acknowledged: true });
  assert.equal(cw.isCwDismissed(tracker), true, "buried provider gets an independent tombstone");
  assert.equal(cw.isCwDismissed(local), true, "buried local source is dismissed");
  assert.ok(
    h.providerCalls.some(
      (call) =>
        call.providers.includes("trakt") &&
        call.item.providerPlaybackIds?.trakt === "provider-checkpoint-42",
    ),
    "the actual provider checkpoint is used for provider cleanup",
  );
});
