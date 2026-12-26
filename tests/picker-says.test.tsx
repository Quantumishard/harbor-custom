import assert from "node:assert/strict";
import test from "node:test";
import type { ScoredStream } from "@/lib/streams/types";
import { stopClock } from "./helpers/flaky-service.ts";
import { act, FILM, renderElement, source } from "./helpers/picker-dom.tsx";

// The turning wheel draws on a canvas while it is loaded, and jsdom has none.
window.HTMLCanvasElement.prototype.getContext = (() => ({ fillRect() {} })) as never;

const { groupRejections } = await import("@/views/play-picker/picker-utils");
const { SourceDiagnostic } = await import("@/views/play-picker/source-diagnostic");
const { TierStrip } = await import("@/views/play-picker/tier-strip");
const { SourceDrawer } = await import("@/views/play-picker/source-drawer");
const { HiddenSources } = await import("@/views/play-picker/hidden-sources");
const { AutoPlayTransition } = await import("@/views/play-picker/auto-play-transition");
const { ProfilesProvider } = await import("@/lib/profiles");
const { PickerEmptyLadder } = await import("@/views/play-picker/picker-empty-ladder");

const none = () => {};
const words = () => document.body.textContent!.replace(/[\u2066-\u2069]/g, "");
async function shown<T>(page: React.ReactNode, read: () => T | Promise<T>): Promise<T> {
  const view = await renderElement(page);
  try {
    return await read();
  } finally {
    await view.unmount();
  }
}

const film = (name: string, partial: Partial<ScoredStream> = {}) =>
  source(`Dune.2021.1080p.WEB.x264-${name}.mkv`, { size: 3e9, ...partial });
const ready = film("READY", { infoHash: null, url: "http://x.invalid/1.mkv" } as never);
const cached = film("CACHED", { cached: { torbox: true } } as never);
const waits = film("WAITS", {
  infoHash: null,
  url: "http://x.invalid/2.mkv",
  name: "[TB download] A",
} as never);
const torrent = film("TORRENT");
const rejected = (...reasons: string[]) =>
  reasons.map((reason) => ({ stream: torrent, reason })) as never[];
const result = (all: ScoredStream[], more: object = {}) =>
  ({ picker: { all }, raw: { addon: all, library: [] }, rejected: [], ...more }) as never;

test("what Harbor leaves out is counted by reason, and a card that is no source not at all", () => {
  assert.deepEqual(
    groupRejections(
      rejected(
        "movie-stub-too-small-for-1080p",
        "new-release-stub-300mb",
        "known-fake-group",
        "title-mismatch",
        "series-result-for-movie",
        "season-pack-not-episode",
        "anime-episode-mismatch:3-vs-4",
        "addon-status-card",
        "no-playable-source",
      ),
    ),
    [
      { label: "stub files", count: 2 },
      { label: "wrong title", count: 2 },
      { label: "sketchy files", count: 1 },
      { label: "season packs", count: 1 },
      { label: "wrong episode", count: 1 },
    ],
  );
});

test("a quiet line says how many sources are hidden and why, and can show them", async () => {
  let all = 0;
  const said = await shown(
    <HiddenSources
      rejected={rejected("title-mismatch", "title-mismatch", "size-stub", "addon-status-card")}
      onShowAll={() => all++}
    />,
    async () => {
      const text = words();
      await act(async () => document.querySelector("button")!.click());
      return text;
    },
  );
  assert.match(said, /3 hidden/);
  assert.match(said, /2 wrong title/);
  assert.equal(all, 1);
  assert.equal(
    await shown(<HiddenSources rejected={rejected("addon-status-card")} onShowAll={none} />, words),
    "",
  );
});

test("the small look counts as ready what starts at once", async () => {
  const said = await shown(
    <SourceDiagnostic result={result([ready, cached, waits, waits, torrent])} />,
    words,
  );
  assert.match(said, /^2 ready/);
});

test("a tile says Instant only when its source starts at once", async () => {
  const said = await shown(
    <TierStrip
      tiers={["4K_HDR", "1080p", "720p"] as never}
      selected={null}
      onSelect={none}
      byTier={{ "4K_HDR": ready, "1080p": waits, "720p": torrent } as never}
      debrids={[]}
    />,
    () =>
      [...document.querySelectorAll("button")].map(
        (tile) => /Instant|Cached|Cache/.exec(tile.textContent!)?.[0],
      ),
  );
  assert.deepEqual(said, ["Instant", "Cache", "Cache"]);
});

test("rows of the small look with one name show the file that tells them apart", async () => {
  const twin = (name: string) => film(name, { name: "[TB+] Addon 1080p" });
  const said = await shown(
    <SourceDrawer
      open
      onToggle={none}
      count={3}
      addonCount={1}
      usedAddons={[]}
      streams={[twin("ONE"), twin("TWO"), film("THREE", { name: "[AD+] Addon 4K" })]}
      debrids={[]}
      getAddonLogo={() => null}
      onPlay={none}
      resolvingId={null}
      showName="Dune"
    />,
    () =>
      [...document.querySelectorAll("li")].map((row) =>
        /-(ONE|TWO|THREE)\.mkv/.test(row.textContent!),
      ),
  );
  assert.deepEqual(said, [true, true, false]);
});

const ladder = (more: object) => (
  <PickerEmptyLadder
    {...({
      meta: { ...FILM, name: "Dune", releaseInfo: "2021" },
      result: result([ready]),
      streams: [ready],
      addonsSettled: true,
      pipelineDone: true,
      streamIds: ["tt1"],
      debridCount: 1,
      addonCount: 1,
      allCount: 1,
      rawCount: 1,
      strictMode: false,
      forceShowAll: false,
      otherTitles: null,
      silent: [],
      onOpenLibrarySettings: none,
      onOpenStreamingSettings: none,
      onShowAll: none,
      onSearchWider: none,
      ...more,
    } as React.ComponentProps<typeof PickerEmptyLadder>)}
  />
);

test("a single source is doubted only when its name is not the title's", async () => {
  assert.equal(await shown(ladder({}), words), "");
  const other = source("Arrakis.Rising.2019.1080p.WEB.x264-AB.mkv");
  assert.match(
    await shown(ladder({ streams: [other], result: result([other]) }), words),
    /may not match/,
  );
  assert.equal(
    await shown(
      ladder({ streams: [other], result: result([other]), otherTitles: ["Arrakis Rising"] }),
      words,
    ),
    "",
  );
});

test("with an add-on that is down or silent, nothing says that there are no sources", async () => {
  const nothing = { allCount: 0, rawCount: 0, streams: [] };
  for (const debridCount of [0, 1]) {
    const down = await shown(
      ladder({
        ...nothing,
        debridCount,
        result: result([], { addonErrors: [{ name: "Torrentio", code: "http" }] }),
      }),
      words,
    );
    assert.match(down, /Torrentio could not be reached/);
    assert.doesNotMatch(down, /got nothing back|No playable streams/);
    const silent = await shown(
      ladder({ ...nothing, debridCount, result: result([]), silent: ["Comet"] }),
      words,
    );
    assert.match(silent, /Still waiting for Comet/);
    assert.doesNotMatch(silent, /got nothing back|No playable streams/);
  }
  assert.match(await shown(ladder({ ...nothing, result: result([]) }), words), /got nothing back/);
});

test("that Harbor waits for an add-on is said only after a moment", async (t) => {
  stopClock(t, window);
  await shown(
    <ProfilesProvider>
      <AutoPlayTransition meta={FILM} resolving={false} waitingFor="Comet" onCancel={none} />
    </ProfilesProvider>,
    async () => {
      assert.doesNotMatch(words(), /Comet|Keeping/);
      await act(() => t.mock.timers.tick(900));
      assert.match(words(), /Comet/);
      assert.match(words(), /Keeping the source/);
    },
  );
});
