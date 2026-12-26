import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { saveNuvioState } from "../src/lib/nuvio/nuvio-client";
import {
  pullDismissedNextUpKeysFromNuvio,
  readCachedDismissedNextUpKeys,
  reconcileNuvioWatched,
  undismissNextUpInNuvioCloud,
} from "../src/lib/nuvio/nuvio-sync";
import type { NuvioWatchedItem } from "../src/lib/nuvio/nuvio-types";
import { cwDismissalCoversEvidence, isCwDismissed } from "../src/lib/cw-dismiss";
import type { LibraryItem } from "../src/lib/stremio";

if (typeof globalThis.window === "undefined") {
  (globalThis as unknown as Record<string, unknown>).window = {
    dispatchEvent: () => true,
    addEventListener() {},
    removeEventListener() {},
  };
}

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

function serverFixture(slot: number, accountId: string) {
  localStorage.clear();
  localStorage.setItem("harbor.account-provider", "nuvio");
  saveNuvioState({
    session: {
      access_token: "token",
      refresh_token: "refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: "bearer",
      user: { id: accountId },
    },
    profiles: [{ id: `profile-${slot}`, name: "Profile", profile_index: slot, user_id: accountId }],
    activeProfileIndex: slot,
    lastSyncedAt: null,
  });
  const cloudDismissed = new Set<string>();
  let watchedRows: NuvioWatchedItem[] = [];
  let pushes = 0;
  let rejectPush = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url: any, opts?: any) => {
    const u = String(url);
    if (u.includes("sync_pull_profile_settings_blob")) {
      const payload = {
        dismissedNextUpKeys: [...cloudDismissed],
      };
      return new Response(
        JSON.stringify([
          {
            settings_json: {
              version: 4,
              features: { continue_watching_settings_payload: JSON.stringify(payload) },
            },
          },
        ]),
        { status: 200 },
      );
    }
    if (u.includes("sync_push_profile_settings_blob")) {
      pushes++;
      if (rejectPush) return new Response(null, { status: 400 });
      const body = JSON.parse(opts?.body ?? "{}");
      const raw = body?.p_settings_json?.features?.continue_watching_settings_payload;
      if (raw) {
        const payload = JSON.parse(raw) as { dismissedNextUpKeys?: string[] };
        cloudDismissed.clear();
        for (const key of payload.dismissedNextUpKeys ?? []) cloudDismissed.add(key);
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (u.includes("sync_pull_watched_items")) {
      return new Response(JSON.stringify(watchedRows), { status: 200 });
    }
    if (u.includes("/rest/v1/watched_items?")) {
      const body = watchedRows;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: {
          "Content-Range": body.length ? `0-${body.length - 1}/${body.length}` : "*/0",
        },
      });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };
  return {
    cloudDismissed,
    setWatched: (rows: NuvioWatchedItem[]) => {
      watchedRows = rows;
    },
    pushes: () => pushes,
    rejectPush: (value: boolean) => {
      rejectPush = value;
    },
    row: (episode: number, watchedAt: number | undefined): NuvioWatchedItem => ({
      profile_id: slot,
      content_id: "tt9000001",
      content_type: "series",
      title: "Round Trip",
      season: 1,
      episode,
      ...(watchedAt != null ? { watched_at: watchedAt } : {}),
    }),
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

test("a lifted Nuvio dismissal is also lifted in the cloud and stays gone on the next pull", async () => {
  const slot = 1;
  const server = serverFixture(slot, "acc-roundtrip");
  try {
    const dismissedAt = Date.now() - 5000;
    const keys = ["tt9000001|-1|-1", "tt9000001", "tt9000001|1|3", "tt9000001|1|2"];
    keys.forEach((key) => server.cloudDismissed.add(key));
    localStorage.setItem(
      `harbor.cw.dismissed.private.v1.nuvio-${slot}`,
      JSON.stringify({ tt9000001: dismissedAt }),
    );
    // Hydrate the cached cloud keys + firstSeen on this device.
    const pulled = await pullDismissedNextUpKeysFromNuvio(slot);
    assert.equal(pulled.has("tt9000001|-1|-1"), true);

    server.setWatched([server.row(1, dismissedAt - 1000), server.row(2, dismissedAt - 500)]);
    await reconcileNuvioWatched(slot, { force: true });
    await settle();
    assert.equal(
      cwDismissalCoversEvidence("tt9000001", 0),
      true,
      "older history does not lift the dismissal",
    );

    const watchedAt = Date.now();
    server.setWatched([
      server.row(1, dismissedAt - 1000),
      server.row(2, dismissedAt - 500),
      server.row(3, watchedAt),
    ]);
    await reconcileNuvioWatched(slot, { force: true });
    await settle();
    assert.equal(cwDismissalCoversEvidence("tt9000001", 0), false, "local marker is lifted");
    assert.deepEqual(
      [...readCachedDismissedNextUpKeys(slot)],
      [],
      "local cloud-key cache is cleared",
    );
    assert.deepEqual([...server.cloudDismissed], [], "cloud blob is cleared");

    await reconcileNuvioWatched(slot, { force: true });
    await settle();
    assert.deepEqual([...readCachedDismissedNextUpKeys(slot)], []);
    assert.equal(
      isCwDismissed({
        _id: "tt9000001",
        type: "series",
        name: "Round Trip",
        removed: false,
        temp: false,
        _ctime: new Date(watchedAt).toISOString(),
        _mtime: new Date(watchedAt).toISOString(),
        state: {
          season: 1,
          episode: 4,
          video_id: "tt9000001:1:4",
          timeOffset: 0,
          duration: 2_640_000,
          lastWatched: new Date(watchedAt).toISOString(),
        },
      } as LibraryItem),
      false,
      "next pull does not hide the show again",
    );
  } finally {
    server.restore();
  }
});

test("undated history cannot promote a newly imported old episode", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const server = serverFixture(4, "mixed");
  try {
    const key = "tt9000001|-1|-1";
    server.cloudDismissed.add(key);
    await pullDismissedNextUpKeysFromNuvio(4);
    t.mock.timers.tick(100);
    server.setWatched([server.row(1, undefined)]);
    await reconcileNuvioWatched(4, { force: true });
    assert.equal(server.cloudDismissed.has(key), true);
    t.mock.timers.tick(100);
    server.setWatched([server.row(1, undefined), server.row(2, Date.now() - 5000)]);
    await reconcileNuvioWatched(4, { force: true });
    assert.equal(server.cloudDismissed.has(key), true);
    assert.equal(server.pushes(), 0);
  } finally {
    server.restore();
  }
});

test("one cloud edit lifts two shows, preserves the movie and retries after failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const server = serverFixture(5, "batch");
  try {
    for (const id of ["tmdb:tv:123", "tmdb:movie:123", "tt9000001"]) {
      server.cloudDismissed.add(`${id}|-1|-1`);
    }
    await pullDismissedNextUpKeysFromNuvio(5);
    t.mock.timers.tick(5000);
    server.setWatched([
      server.row(1, Date.now()),
      { ...server.row(2, Date.now()), content_id: "tmdb:tv:123" },
    ]);
    server.rejectPush(true);
    await reconcileNuvioWatched(5, { force: true });
    assert.equal(server.pushes(), 1);
    assert.equal(server.cloudDismissed.size, 3);
    server.rejectPush(false);
    await reconcileNuvioWatched(5, { force: true });
    assert.equal(server.pushes(), 2);
    assert.deepEqual([...server.cloudDismissed], ["tmdb:movie:123|-1|-1"]);
    await reconcileNuvioWatched(5, { force: true });
    assert.equal(server.pushes(), 2);
  } finally {
    server.restore();
  }
});

test("concurrent manual removals cannot restore each other's cloud keys", async () => {
  const server = serverFixture(6, "concurrent");
  try {
    server.cloudDismissed.add("tt123|-1|-1");
    server.cloudDismissed.add("tt456|-1|-1");
    const results = await Promise.all([
      undismissNextUpInNuvioCloud(6, "tt123"),
      undismissNextUpInNuvioCloud(6, "tt456"),
    ]);
    assert.deepEqual(results, [true, true]);
    assert.equal(server.cloudDismissed.size, 0);
  } finally {
    server.restore();
  }
});

test("a cloud-only dismissal survives hydration and lifts only after newer watching", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const slot = 2;
  const server = serverFixture(slot, "acc-cloud-only");
  try {
    const oldWatch = Date.now() - 100_000;
    server.cloudDismissed.add("tt9000001|-1|-1");
    server.setWatched([server.row(2, oldWatch)]);
    await reconcileNuvioWatched(slot, { force: true });
    await settle();
    assert.equal(
      server.cloudDismissed.has("tt9000001|-1|-1"),
      true,
      "fresh-device history older than firstSeen must not lift a cloud-only dismissal",
    );
    assert.equal(cwDismissalCoversEvidence("tt9000001", 0), false);

    t.mock.timers.tick(5);
    const newerWatch = Date.now();
    server.setWatched([server.row(2, oldWatch), server.row(3, newerWatch)]);
    await reconcileNuvioWatched(slot, { force: true });
    await settle();
    assert.deepEqual([...server.cloudDismissed], []);
    await reconcileNuvioWatched(slot, { force: true });
    await settle();
    assert.deepEqual([...readCachedDismissedNextUpKeys(slot)], []);
  } finally {
    server.restore();
  }
});

test("a new undated episode can lift a cloud-only dismissal", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const slot = 3;
  const server = serverFixture(slot, "acc-no-timestamp");
  try {
    server.cloudDismissed.add("tt9000001|-1|-1");
    server.setWatched([server.row(1, Date.now() - 100_000)]);
    await reconcileNuvioWatched(slot, { force: true });
    await settle();
    assert.equal(server.cloudDismissed.has("tt9000001|-1|-1"), true);

    t.mock.timers.tick(5);
    server.setWatched([server.row(1, Date.now() - 100_000), server.row(2, undefined)]);
    await reconcileNuvioWatched(slot, { force: true });
    await settle();
    assert.deepEqual([...server.cloudDismissed], []);
  } finally {
    server.restore();
  }
});
