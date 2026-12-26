import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { LibraryItem } from "../src/lib/stremio";

(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ ??= {
  invoke: async () => null,
  transformCallback: () => 0,
};

const { dismissCw, cwDismissalCoversEvidence, isCwDismissed, undismissCw } =
  await import("../src/lib/cw-dismiss.ts");
const { isDurableKey } = await import("../src/lib/durable-store.ts");
const { saveLocalCw, localCwEntry, listLocalCw } = await import("../src/lib/local-cw.ts");

const item = (id = "tt-derived"): LibraryItem => ({
  _id: id,
  type: "series",
  name: "Derived",
  removed: false,
  external: "nuvio",
  _mtime: "2026-10-22T10:00:00Z",
  state: {
    season: 1,
    episode: 2,
    video_id: `${id}:1:2`,
    timeOffset: 0,
    duration: 2_640_000,
    lastWatched: "2026-10-22T10:00:00Z",
  },
});

test("dismissal stores and the one-shot migration marker are durable", () => {
  assert.equal(isDurableKey("harbor.cw.dismissed.v1"), true);
  assert.equal(isDurableKey("harbor.cw.dismissed.private.v1.profile-a"), true);
  assert.equal(isDurableKey("harbor.cw.dismissed.private-migrated.v1"), true);
});

test("grouped and far-future dismissals keep covering watched evidence", () => {
  localStorage.clear();
  const library = item("tt-grouped-lib");
  const future = new Date(Date.now() + 10 * 60_000).toISOString();
  const simkl: LibraryItem = {
    ...item("tt-grouped"),
    external: "simkl",
    state: { ...item().state!, lastWatched: future },
  };
  const grouped = { ...library, cwMembers: [library, simkl] } as LibraryItem & {
    cwMembers: LibraryItem[];
  };
  dismissCw(grouped, null);
  assert.equal(
    cwDismissalCoversEvidence("tt-grouped", Date.now() - 1000),
    true,
    "a grouped source dismissal covers older watched history",
  );
  assert.equal(
    cwDismissalCoversEvidence("tt-grouped", Date.parse(future)),
    true,
    "an already-recorded far-future stamp is not new playback evidence",
  );
  assert.equal(
    cwDismissalCoversEvidence("tt-grouped", Date.now() + 11 * 60_000),
    false,
    "a genuinely newer event beyond the recorded skew still lifts it",
  );
});

test("a derived later-episode target without newer playback stays dismissed", () => {
  localStorage.clear();
  const value = item("tt-derived-later");
  dismissCw(value, null);
  const derivedLater: LibraryItem = {
    ...value,
    state: {
      ...value.state!,
      season: 1,
      episode: 4,
      video_id: "tt-derived-later:1:4",
      timeOffset: 0,
    },
  };
  assert.equal(isCwDismissed(derivedLater), true);
  assert.equal(
    isCwDismissed({
      ...derivedLater,
      state: {
        ...derivedLater.state!,
        lastWatched: new Date(Date.now() + 60_000).toISOString(),
      },
    }),
    false,
  );
});

test("undismissCw clears every alias, source and grouped spelling it consults", () => {
  localStorage.clear();
  const value = item("tt-clear-all");
  const grouped = { ...value, cwMembers: [value] } as LibraryItem & { cwMembers: LibraryItem[] };
  dismissCw(grouped, null);
  const other = item("tt-other");
  dismissCw(other, null);
  undismissCw("tt-clear-all");
  assert.equal(isCwDismissed(value), false);
  assert.equal(isCwDismissed(other), true);
  const records = JSON.parse(localStorage.getItem("harbor.cw.dismissed.v1") ?? "{}");
  assert.equal(
    Object.keys(records).some((key) => key.includes("tt-clear-all")),
    false,
  );
});

test("timestamp-less derived entries survive the localCW cap by seenAt", () => {
  localStorage.clear();
  for (let i = 1; i <= 60; i += 1) {
    saveLocalCw(
      {
        id: `tt-cap-${i}`,
        type: "series",
        name: `Show ${i}`,
        season: 1,
        episode: 1,
        positionMs: 1000,
        durationMs: 100000,
        t: i,
      },
      "nuvio-1",
    );
  }
  saveLocalCw(
    {
      id: "tt-cap-derived",
      type: "series",
      name: "Derived",
      season: 1,
      episode: 2,
      positionMs: 0,
      durationMs: 2_640_000,
      external: "nuvio",
      t: 0,
      seenAt: Date.now(),
    },
    "nuvio-1",
  );
  assert.ok(localCwEntry("tt-cap-derived", false, "nuvio-1"));
  assert.equal(localCwEntry("tt-cap-1", false, "nuvio-1"), null, "oldest real entry is evicted");
  assert.equal(
    listLocalCw(false, "nuvio-1")[0].id,
    "tt-cap-derived",
    "seenAt keeps the timestamp-less entry sorted by when it was observed",
  );
});

test("restored migration marker stops shared dismissals copying into other profiles", () => {
  localStorage.clear();
  localStorage.setItem("harbor.cw.dismissed.v1", JSON.stringify({ tt_shared: Date.now() }));
  localStorage.setItem("harbor.cw.dismissed.private-migrated.v1", "1");
  localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({
      activeId: "D",
      profiles: [{ id: "A", isPrimary: true }, { id: "C" }, { id: "D", shareStremioWith: "A" }],
    }),
  );
  localStorage.setItem("harbor.settings.shared", JSON.stringify({ cwPerProfile: true }));
  cwDismissalCoversEvidence("tt_shared", 0);
  assert.equal(localStorage.getItem("harbor.cw.dismissed.private.v1.D"), null);
  assert.equal(localStorage.getItem("harbor.cw.dismissed.private.v1.C"), null);
});

test("the title page does not import dismissed cards or zero-position hints as fresh progress", () => {
  const source = readFileSync(new URL("../src/views/detail.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(isCwDismissed\(libraryItem\)\) return;/);
  assert.match(source, /if \(offsetMs > 0\) \{/);
  assert.match(
    source,
    /const rowT = Number\.isFinite\(rawRowT\) && rawRowT > 0 \? rawRowT : undefined;/,
  );
});
