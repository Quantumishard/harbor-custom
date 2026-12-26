import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { useEffect, useRef, type ReactNode } from "react";
import { json } from "./helpers/flaky-service.ts";
import { openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";
import { act } from "./helpers/picker-dom.tsx";
import { later, settle } from "./helpers/window-keys.tsx";

const { EpisodeWatchedMenu } = await import("@/components/episode-watched-menu");
const { dismissCw, isCwDismissed } = await import("@/lib/cw-dismiss");
const { listLocalCw, saveLocalCw } = await import("@/lib/local-cw");
const { isManuallyWatched } = await import("@/lib/manual-watched");
const { markMetaWatched } = await import("@/lib/mark-watched");
const { setContextWatched, setContextWatchlist } = await import("@/lib/media-context-actions");
const { captureMembershipProfile, isMembershipProfileCurrent, isSharedProfileCurrent } =
  await import("@/lib/membership-operations");
const { setActiveNuvioProfile } = await import("@/lib/nuvio/nuvio-profiles");
const { reconcileNuvioWatched, startNuvioMutationRetry } = await import("@/lib/nuvio/nuvio-sync");
const { finishPlaybackTrace } = await import("@/lib/perf/playback-trace");
const { readPlayback } = await import("@/lib/playback-history");
const { readResumeEntry, saveResumeMs } = await import("@/lib/resume");
const trakt = await import("@/lib/trakt/session");
const { usePickHandler } = await import("@/views/play-picker/use-pick-handler");
const { MutationObserver } = window as unknown as typeof globalThis;
Object.assign(globalThis, { innerWidth: 1000, innerHeight: 800, MutationObserver });

/** What Harbor sends what waits with. */
function Post() {
  useEffect(startNuvioMutationRetry, []);
  return null;
}

/** Trakt takes what it is sent. */
const added = { episodes: 2, shows: 1 };
const EPISODES = ["_s1e1", "_s1e2"];
let titles = 0;

/**
 * Two people share one Nuvio account, and One is there. What is asked at an address that is `slow`
 * is answered just as Two is chosen.
 */
async function atOnes(t: TestContext, slow: RegExp, part: ReactNode = <Post />) {
  titles += 1;
  const series = { id: `tt770000${titles}`, type: "series" as const, name: "A series" };
  const videos = [1, 2].map((episode) => ({
    id: `${series.id}:1:${episode}`,
    season: 1,
    episode,
    released: "2020-01-01T00:00:00.000Z",
  }));
  const waiting: (() => void)[] = [];
  let held = true;
  const answers = () => {
    held = false;
    for (const answer of waiting.splice(0)) answer();
  };
  const { family, unmount } = await openWithNuvio(part, () => {
    const family = nuvioFamily();
    const nuvio = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      const address = String(input);
      if (held && slow.test(address)) await new Promise<void>((done) => waiting.push(done));
      if (address.endsWith(`/meta/series/${series.id}.json`))
        return json({ meta: { ...series, videos } });
      if (address.includes("trakt")) return init?.body ? json({ added }) : json([]);
      return nuvio(input, init);
    }) as typeof fetch;
    return family;
  });
  const createdAt = Math.floor(Date.now() / 1000);
  const session = { accessToken: "made-up", refreshToken: "made-up", createdAt };
  await act(() => trakt.setSession({ ...session, expiresIn: 90 * 24 * 3600, username: null }));
  t.after(async () => {
    await act(() => trakt.setSession(null));
    await unmount();
  });
  await settle();
  return {
    family,
    series,
    /** Both parts of the series, as the account names them. */
    parts: EPISODES.map((episode) => series.id + episode),
    waits: () => waiting.length,
    /** Which parts this PC shows as seen to the one who is there. */
    ticked: () => [1, 2].filter((episode) => isManuallyWatched(series.id, 1, episode)),
    answers: () => act(answers),
    choosesTwo: async () => {
      await act(() => {
        setActiveNuvioProfile(2, { unlocked: true });
        answers();
      });
      await settle(600);
    },
    /** The account gets what waits for somebody as soon as they are there again. */
    oneIsBack: async () => {
      await act(() => setActiveNuvioProfile(1, { unlocked: true }));
      await later(5);
    },
  };
}

test("whoever is chosen in the same Nuvio account is another person", async (t) => {
  const home = await atOnes(t, /never/);
  const one = captureMembershipProfile();
  assert.ok(isMembershipProfileCurrent(one));
  await home.choosesTwo();
  assert.ok(!isMembershipProfileCurrent(one));
  assert.ok(isSharedProfileCurrent(one), "lists and collections are for both");
});

for (const [what, slow] of [
  ["its parts are looked up", /\/meta\/series\//],
  ["Trakt is told", /trakt/],
] as const)
  test(`a series marked as seen from its card is seen by who did it, also while ${what}`, async (t) => {
    const home = await atOnes(t, slow);
    await act(() => void markMetaWatched(home.series));
    await settle();
    assert.ok(home.waits() > 0);
    await home.choosesTwo();
    assert.deepEqual(home.ticked(), []);
    await home.oneIsBack();
    assert.deepEqual(home.family.of(1).watched, home.parts);
    assert.deepEqual(home.family.of(2).watched, []);
    assert.deepEqual(home.ticked(), [1, 2]);
  });

test("so is one that is marked in its menu", async (t) => {
  const home = await atOnes(t, /trakt/);
  let done: Awaited<ReturnType<typeof setContextWatched>> | null = null;
  await act(() => void setContextWatched(home.series, true).then((result) => (done = result)));
  await settle();
  assert.ok(home.waits() > 0);
  await home.choosesTwo();
  assert.deepEqual(home.ticked(), []);
  await home.oneIsBack();
  assert.deepEqual(home.family.of(1).watched, home.parts);
  assert.deepEqual(home.family.of(2).watched, []);
  assert.deepEqual([...new Set(done!.outcomes.map(({ status }) => status))], ["updated"]);
});

test("nothing is marked for the one who is chosen while the menu looks the parts up", async (t) => {
  const home = await atOnes(t, /\/meta\/series\//);
  let said = "";
  await act(
    () => void setContextWatched(home.series, true).catch(({ message }) => (said = message)),
  );
  await settle();
  await home.choosesTwo();
  assert.ok(said);
  assert.deepEqual(home.ticked(), []);
  assert.deepEqual([home.family.of(1).watched, home.family.of(2).watched], [[], []]);
});

test("a title that is saved in the menu is in the list of who saved it", async (t) => {
  const home = await atOnes(t, /trakt/);
  await act(() => void setContextWatchlist(home.series, true));
  await settle();
  assert.ok(home.waits() > 0);
  await home.choosesTwo();
  assert.deepEqual([home.family.listed(1), home.family.listed(2)], [[home.series.id], []]);
});

test("only who marks an episode as not seen loses the place in it", async (t) => {
  const series = { id: "tt7700099", name: "A series" };
  const target = { x: 0, y: 0, season: 1, episode: 2, watched: true };
  const place = (slot: number) => readResumeEntry(series.id, 1, 2, `nuvio-${slot}`)?.ms ?? 0;
  let closed = false;
  const onClose = () => (closed = true);
  const menu = (
    <EpisodeWatchedMenu metaId={series.id} meta={series} target={target} onClose={onClose} />
  );
  const home = await atOnes(t, /trakt/, menu);
  for (const slot of [1, 2])
    saveResumeMs(series.id, 60_000, 1, 2, undefined, undefined, undefined, `nuvio-${slot}`);
  await act(() => document.querySelector(".lucide-eye-off")!.closest("button")!.click());
  await settle();
  assert.ok(home.waits() > 0);
  await home.choosesTwo();
  assert.deepEqual([place(1), place(2)], [0, 60_000]);
  assert.ok(closed, "the menu goes with who opened it");
});

test("a place in the next part stays while the history is fetched and Two is chosen", async (t) => {
  const home = await atOnes(t, /settings_blob/);
  const { id } = home.series;
  const card = { id, type: "series" as const, name: id, season: 1, episode: 2, t: 1 };
  saveLocalCw({ ...card, positionMs: 7, durationMs: 90 }, "nuvio-1");
  home.family.tick(1, `${id}_s1e1`, 0);
  await act(() => void reconcileNuvioWatched(1, { force: true }));
  await settle();
  assert.ok(home.waits() > 0);
  await home.choosesTwo();
  const [held] = listLocalCw(false, "nuvio-1");
  assert.deepEqual([held?.episode, held?.positionMs], [2, 7]);
});

test("what one goes on with stays theirs while their history is fetched", async (t) => {
  const home = await atOnes(t, /settings_blob/);
  const card = (id: string, slot: number) =>
    saveLocalCw(
      { id, type: "series", name: id, season: 1, episode: 1, positionMs: 1, durationMs: 9, t: 1 },
      `nuvio-${slot}`,
    );
  const cards = (slot: number) =>
    listLocalCw(false, `nuvio-${slot}`).map(({ id, episode }) => [id, episode]);
  const { id } = home.series;
  const item = { _id: id, type: "series", name: id, state: { video_id: `${id}:1:1` } } as never;
  // Put away, and then somebody goes on with it on the phone.
  dismissCw(item, null);
  card(id, 1);
  await settle();
  home.family.tick(1, `${id}_s1e1`, 0);
  await act(() => void reconcileNuvioWatched(1, { force: true }));
  await settle();
  assert.ok(home.waits() > 0);
  home.family.stop(2, "tt7700098_s1e1", 10, 0);
  card("tt7700098", 2);
  await home.choosesTwo();
  assert.deepEqual(cards(1), [[id, 1]], "it stops when somebody else is there");
  assert.deepEqual(cards(2), [["tt7700098", 1]]);
  await home.oneIsBack();
  await act(() => reconcileNuvioWatched(1, { force: true }));
  assert.deepEqual(cards(1), [[id, 2]], "the next part");
  assert.ok(!isCwDismissed(item));
});

for (const stays of [true, false])
  test(`a film opens for who has chosen it${stays ? "" : ", and not for the next one"}`, async (t) => {
    const film = { id: "tt7700097", type: "movie" as const, name: "A film" };
    const opened: string[] = [];
    let choose!: ReturnType<typeof usePickHandler>;
    let error: unknown = null;
    const nothing = () => {};
    function Picker() {
      const auto = useRef(false);
      const invited = useRef(null);
      choose = usePickHandler({
        meta: film,
        debrids: [],
        isCached: () => true,
        seasonLock: false,
        p2pAutoConsent: false,
        streamMode: "both",
        inSession: false,
        canInvite: false,
        inviteSentRef: invited,
        sendInvite: nothing,
        claimHost: nothing,
        openPlayer: ({ meta, playbackTraceId }) => {
          opened.push(meta.id);
          finishPlaybackTrace(playbackTraceId, "aborted");
        },
        autoActive: false,
        autoAttemptIdx: 0,
        autoCandidatesLength: 0,
        autoFiredRef: auto,
        setAutoAttemptIdx: nothing,
        setAutoExhausted: nothing,
        setFailedStreams: nothing,
        setResolveError: (now) => (error = now),
        setResolving: nothing,
      });
      return null;
    }
    const home = await atOnes(t, /made\.up/, <Picker />);
    await act(() =>
      choose.onPlay(
        { url: "https://made.up/a-film", title: "A film", audio: { codec: "Other" } } as never,
        false,
      ),
    );
    await settle();
    assert.equal(home.waits(), 1);
    await (stays ? home.answers() : home.choosesTwo());
    await settle();
    assert.deepEqual(opened, stays ? [film.id] : []);
    assert.equal(Boolean(error), !stays, "it says so");
    assert.equal(Boolean(readPlayback(film.id)), stays);
  });
