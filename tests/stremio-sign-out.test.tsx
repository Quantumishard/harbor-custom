import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { click, settle } from "./helpers/window-keys.tsx";

const { useAuth } = await import("@/lib/auth");
const { dismissCw, isCwDismissed } = await import("@/lib/cw-dismiss");
const { listLocalCwMerged, saveLocalCw } = await import("@/lib/local-cw");
const {
  applyRemoteWatched,
  dismissManualWatched,
  isManualWatchedDismissed,
  manualWatchedLibraryItems,
  manualWatchedState,
  recordManualWatchedMeta,
  remoteWatchedKeys,
  setManualWatched,
  unwatchedAt,
} = await import("@/lib/manual-watched");
const { isMovieWatchedLocal, setMovieWatchedLocal } = await import("@/lib/movie-watched");
const { dismissEpisodes, isDismissed } = await import("@/lib/new-episodes");
const { readPlayback, savePlayback, subscribePlayback } = await import("@/lib/playback-history");
const { useProfiles } = await import("@/lib/profiles");
const { adoptRemoteResume, readResumeMs, saveResumeBatch, saveResumeMs } =
  await import("@/lib/resume");
const { stremioSessionKey } = await import("@/lib/stremio-session");
const { isWatchedFlagged, setWatchedFlag } = await import("@/lib/watched-flag");
const { listWatchEvents, recordWatchEvent, subscribeWatchEvents } =
  await import("@/lib/watch-events");
const { addToWatchlist, readLocalEntries, setWatchlistAggregate, watchlistAllIds } =
  await import("@/lib/watchlist");
const { AccountProviderPanel } = await import("@/views/settings/account/account-provider-panel");
const { StremioCard } = await import("@/views/settings/account/stremio-card");

/** What the one who puts it onto the public page knows of. */
let events = listWatchEvents();
subscribeWatchEvents(() => (events = listWatchEvents()));

/** What this PC keeps of a title: how it gets there, and whether it is seen. */
const KEPT: Record<
  string,
  { keep: (id: string, person: string) => void; seen: (id: string) => unknown }
> = {
  "episode marked": {
    keep: (id) => setManualWatched(id, 1, 1, true),
    seen: (id) => manualWatchedState(id, 1, 1),
  },
  "episode unmarked": {
    keep: (id) => setManualWatched(id, 1, 2, false),
    seen: (id) => manualWatchedState(id, 1, 2) === false && unwatchedAt(id, 1, 2),
  },
  "episode marked elsewhere": {
    keep: (id) => applyRemoteWatched(id, [{ season: 1, episode: 3 }], []),
    seen: (id) => remoteWatchedKeys(id).has("1:3"),
  },
  "among the marked": {
    keep: (id) => recordManualWatchedMeta(id, { type: "series", name: id }),
    seen: (id) => manualWatchedLibraryItems().some((item) => item._id === id),
  },
  "film marked": {
    keep: (id) => setMovieWatchedLocal(id, true),
    seen: (id) => isMovieWatchedLocal(id),
  },
  badge: { keep: (id) => setWatchedFlag(id, true), seen: (id) => isWatchedFlagged(id) },
  begun: {
    keep: (id, person) =>
      saveLocalCw(
        { id, type: "movie", name: id, positionMs: 600_000, durationMs: 6_000_000, t: Date.now() },
        person,
      ),
    seen: (id) => listLocalCwMerged().some((entry) => entry.id === id),
  },
  "where it was": {
    keep: (id, person) =>
      saveResumeMs(id, 600_000, undefined, undefined, undefined, undefined, undefined, person),
    seen: (id) => readResumeMs(id) > 0,
  },
  statistics: {
    keep: (id) => recordWatchEvent({ id, type: "movie", name: id, at: Date.now() }),
    seen: (id) => events.some((event) => event.id === id),
  },
  "what was played": {
    keep: (id) => savePlayback(id, { infoHash: "a".repeat(40), title: id }),
    seen: (id) => readPlayback(id),
  },
  "wants to see": {
    keep: (id) => addToWatchlist({ id, type: "movie", name: id }),
    seen: (id) => readLocalEntries().some((entry) => entry.id === id),
  },
};
const ALL = Object.keys(KEPT);
const seen = (id: string) => ALL.filter((what) => KEPT[what].seen(id));
const [HERS, HIS, LATER] = ["tt0000001", "tt0000002", "tt0000003"];

let homes = 0;

type Household = { ben?: "hers" | "his"; annasId?: string };

/**
 * The account page of a household. Anna has the first profile and a Stremio account. Ben is there
 * too if `ben` says which account he uses.
 */
async function home(t: TestContext, { ben, annasId = "anna" }: Household = {}) {
  homes += 1;
  const [anna, bens] = [`p-anna-${homes}`, `p-ben-${homes}`];
  const stremio = { silent: 0, isOverloaded: false, refusal: "", meanwhile: async () => {} };
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const user = (id: string) => ({ _id: id, email: `${id}@home.example` });
    if (String(input).endsWith("/login")) {
      const id = body.email.split("@")[0];
      await stremio.meanwhile();
      return Response.json({ result: { authKey: `key-${id}`, user: user(id) } });
    }
    if (String(input).endsWith("/getUser")) {
      if (stremio.silent-- > 0) {
        if (stremio.isOverloaded) return new Response("Bad gateway", { status: 502 });
        throw new TypeError("Failed to fetch");
      }
      if (stremio.refusal) return Response.json({ error: { message: stremio.refusal } });
      return Response.json({ result: user(body.authKey.split("-").at(-1)) });
    }
    return Response.json({ result: [] });
  }) as typeof fetch;

  let now!: { auth: ReturnType<typeof useAuth>; profiles: ReturnType<typeof useProfiles> };
  function Reads() {
    now = { auth: useAuth(), profiles: useProfiles() };
    return null;
  }
  const view = await openHarbor(
    <>
      <AccountProviderPanel />
      <StremioCard />
      <Reads />
    </>,
    () => {
      const person = {
        avatar: null,
        color: "#888888",
        createdAt: 1,
        kid: null,
        passwordHash: null,
      };
      const profiles = [
        {
          ...person,
          id: anna,
          name: "Anna",
          isPrimary: true,
          shareStremioWith: null as string | null,
        },
      ];
      if (ben)
        profiles.push({
          ...person,
          id: bens,
          name: "Ben",
          isPrimary: false,
          shareStremioWith: ben === "hers" ? anna : null,
        });
      const settings = JSON.stringify({ profilePromptInterval: "never" });
      localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId: anna }));
      localStorage.setItem("harbor.settings", settings);
      localStorage.setItem("harbor.settings.shared", settings);
      const signedIn = (id: string) =>
        JSON.stringify({ authKey: `key-${id}`, user: { _id: id, email: `${id}@home.example` } });
      localStorage.setItem(stremioSessionKey(anna), signedIn(annasId));
      if (ben === "his") localStorage.setItem(stremioSessionKey(bens), signedIn("ben"));
    },
  );
  t.after(view.unmount);

  const opens = async (id: string) => {
    await act(() => void now.profiles.selectProfile(id));
    await settle();
  };
  return {
    stremio,
    anna,
    auth: () => now.auth,
    annaOpens: () => opens(anna),
    benOpens: () => opens(bens),
    /** The person who is there watches a title, marks it and wants to see it again. */
    watches: async (id: string) => {
      await act(() => ALL.forEach((what) => KEPT[what].keep(id, now.profiles.activeId!)));
      await settle();
    },
    signsOut: () => click("Sign out"),
    signsIn: async (who: string) => {
      await act(() => now.auth.signIn(`${who}@home.example`, "made up"));
      await settle();
    },
  };
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].some((one) => one.textContent === name);

/** The household goes over to its other account. */
async function uses(provider: "stremio" | "nuvio") {
  localStorage.setItem("harbor.account-provider", provider);
  await act(() => void window.dispatchEvent(new CustomEvent("harbor:account-provider-changed")));
  await settle();
}

test("who uses somebody else's account signs out, and that person keeps everything", async (t) => {
  const house = await home(t, { ben: "hers" });
  await house.watches(HERS);
  await house.benOpens();
  assert.ok(button("Sign out"));

  await house.signsOut();
  assert.ok(button("Sign in"), "Ben is told that he is still signed in");
  assert.equal(house.auth().user, null);

  await house.annaOpens();
  assert.deepEqual(seen(HERS), ALL);
  assert.equal(house.auth().user?._id, "anna");
});

test("who uses somebody else's account takes along what was watched in the own profile", async (t) => {
  const house = await home(t, { ben: "hers" });
  await house.benOpens();
  await house.watches(HIS);
  await house.signsOut();
  assert.ok(seen(HIS).includes("begun"));
  assert.ok(seen(HIS).includes("where it was"));
});

test("after signing out nothing shows what was watched, and the same account brings it back", async (t) => {
  const house = await home(t);
  await house.watches(HERS);
  // This one is in the library of the account.
  await act(() => setWatchlistAggregate([LATER]));
  let told = false;
  t.after(subscribePlayback(() => (told = true)));
  await house.signsOut();
  assert.deepEqual(seen(HERS), []);
  assert.deepEqual(watchlistAllIds(), []);
  assert.ok(told, "a page that shows what was played does not hear of it");

  await house.signsIn("anna");
  assert.deepEqual(seen(HERS), ALL);
});

test("another account sees nothing of it, and each one finds its own again", async (t) => {
  const house = await home(t);
  await house.watches(HERS);
  await house.signsOut();
  await house.signsIn("ben");
  assert.deepEqual(seen(HERS), []);
  await house.watches(HIS);

  // Without signing out first.
  await house.signsIn("anna");
  assert.deepEqual(seen(HERS), ALL);
  assert.deepEqual(seen(HIS), []);

  await house.signsIn("ben");
  assert.deepEqual(seen(HERS), []);
  assert.deepEqual(seen(HIS), ALL);
});

test("what is watched while nobody is signed in stays, and what came later counts", async (t) => {
  const house = await home(t);
  await house.watches(HERS);
  await house.signsOut();
  await house.watches(LATER);
  await act(() => setManualWatched(HERS, 1, 1, false));

  await house.signsIn("anna");
  assert.deepEqual(seen(LATER), ALL);
  assert.deepEqual(
    seen(HERS),
    ALL.filter((what) => what !== "episode marked"),
  );
  assert.deepEqual(
    events.map((event) => event.id),
    [LATER, HERS],
  );
});

test("a card that was taken away is so only for the account that it was taken from", async (t) => {
  const house = await home(t, { ben: "hers" });
  // Each of the two has an own Continue watching.
  localStorage.setItem("harbor.settings.shared", JSON.stringify({ cwPerProfile: true }));
  const card = { _id: HERS, type: "movie", name: HERS, state: { timeOffset: 600_000 } } as never;
  await act(() => dismissCw(card, null));
  assert.ok(isCwDismissed(card));
  await house.signsIn("second");
  assert.ok(!isCwDismissed(card));
  await house.signsIn("anna");
  assert.ok(isCwDismissed(card));
});

test("a film that is finished while nobody is signed in does not come back as begun", async (t) => {
  const house = await home(t);
  const begun = ["begun", "where it was"];
  await act(() => begun.forEach((what) => KEPT[what].keep(HERS, house.anna)));
  await house.signsOut();
  await act(() => setMovieWatchedLocal(HERS, true));
  await house.signsIn("anna");
  assert.deepEqual(seen(HERS), ["film marked"]);
});

test("a title that is marked again while nobody is signed in does not stay hidden", async (t) => {
  const house = await home(t);
  await act(() => [HERS, HIS].forEach((id) => dismissManualWatched(id)));
  await house.signsOut();
  assert.ok(!isManualWatchedDismissed(HERS));
  await act(() => recordManualWatchedMeta(HERS, { type: "series", name: "Seen again" }));
  await house.signsIn("anna");
  assert.deepEqual([HERS, HIS].map(isManualWatchedDismissed), [false, true]);
});

test("a list that is full forgets the oldest first", async (t) => {
  const house = await home(t);
  const hers = `stremio.${house.anna}`;
  dismissEpisodes(
    Array.from({ length: 600 }, (_, at) => `${HERS}:1:${at}`),
    hers,
  );
  await house.signsOut();
  dismissEpisodes([LATER], hers);
  await house.signsIn("anna");
  dismissEpisodes([HIS], hers);
  assert.deepEqual(
    [`${HERS}:1:0`, `${HERS}:1:599`, LATER, HIS].map((episode) => isDismissed(episode, hers)),
    [false, true, true, true],
  );
});

test("the places that an account has brought go with it and come back with it", async (t) => {
  const house = await home(t);
  adoptRemoteResume(HERS, 600_000, Date.now());
  assert.deepEqual(seen(HERS), ["where it was"]);
  await house.signsOut();
  assert.deepEqual(seen(HERS), []);
  await house.signsIn("anna");
  assert.deepEqual(seen(HERS), ["where it was"]);
});

test("everybody else keeps the resume points when somebody signs out", async (t) => {
  const house = await home(t, { ben: "his" });
  await house.benOpens();
  await house.watches(HIS);
  // One that came from another service, for all profiles.
  saveResumeBatch([{ id: LATER, ms: 600_000, source: "trakt" }]);
  await house.annaOpens();
  await house.watches(HERS);
  await house.signsOut();

  await house.benOpens();
  assert.deepEqual(seen(HIS), ALL);
  assert.deepEqual(seen(LATER), ["where it was"]);
  assert.equal(house.auth().user?._id, "ben");
});

test("who uses somebody else's account can sign in with an own one", async (t) => {
  const house = await home(t, { ben: "hers" });
  await house.watches(HERS);
  await house.benOpens();
  await house.signsIn("ben");
  assert.equal(house.auth().user?._id, "ben");
  await house.watches(HIS);

  await house.annaOpens();
  assert.equal(house.auth().user?._id, "anna");
  assert.deepEqual(seen(HERS), ALL);
  await house.benOpens();
  assert.deepEqual(seen(HIS), ALL);
});

test("Stremio does not say whose key it is: nobody is signed in with it, and nothing changes", async (t) => {
  const house = await home(t);
  await house.watches(HERS);
  const refused = async () => {
    const said = house.auth().signInWithKey("new-key-anna").then(String, String);
    await settle(10_000);
    assert.equal(house.auth().authKey, "key-anna");
    assert.deepEqual(seen(HERS), ALL);
    return said;
  };
  house.stremio.silent = Infinity;
  assert.doesNotMatch(await refused(), /Failed to fetch/, "the words are the browser's");
  house.stremio.isOverloaded = true;
  assert.doesNotMatch(await refused(), /getUser|502/, "the words are for a developer");
  house.stremio.silent = 0;
  house.stremio.refusal = "This key is no longer valid";
  assert.match(await refused(), /This key is no longer valid/);

  // Only the first question got lost.
  house.stremio.refusal = "";
  house.stremio.silent = 1;
  const signedIn = house.auth().signInWithKey("new-key-anna");
  await settle(10_000);
  await signedIn;
  await settle();
  assert.equal(house.auth().authKey, "new-key-anna");
  assert.deepEqual(seen(HERS), ALL);
});

const MADE_UP = "stremio:key-anna";

test("an id that an older Harbor made up does not count as somebody else", async (t) => {
  const house = await home(t, { annasId: MADE_UP });
  await house.watches(HERS);
  await house.signsIn("anna");
  assert.deepEqual(seen(HERS), ALL);
});

test("what was watched with an id that was made up comes back too", async (t) => {
  const house = await home(t, { annasId: MADE_UP });
  await house.watches(HERS);
  await house.signsOut();
  assert.deepEqual(seen(HERS), []);
  await house.signsIn("anna");
  assert.deepEqual(seen(HERS), ALL);
});

test("a storage that is almost full loses nothing either", async (t) => {
  Object.assign(globalThis, { DOMException: window.DOMException });
  const house = await home(t);
  await house.watches(HERS);
  savePlayback(LATER, { infoHash: "b".repeat(40), title: "x".repeat(5_000) });
  const used = Object.entries(localStorage).reduce((sum, [k, v]) => sum + k.length + v.length, 0);
  localStorage.setItem("full", "x".repeat(5_000_000 - used - 1_000));

  await house.signsOut();
  assert.deepEqual(seen(HERS), []);
  await house.signsIn("anna");
  assert.deepEqual(seen(HERS), ALL);
  assert.ok(readPlayback(LATER));
});

test("a storage without any room left loses nothing either", async (t) => {
  Object.assign(globalThis, { DOMException: window.DOMException });
  // So long that the names no longer fit once they say whose the things are.
  const id = "anna".repeat(100);
  const house = await home(t, { annasId: id });
  await house.watches(HERS);
  const used = Object.entries(localStorage).reduce((sum, [k, v]) => sum + k.length + v.length, 0);
  localStorage.setItem("full", "x".repeat(5_000_000 - used - 4));
  await house.signsOut();
  assert.ok(seen(HERS).length > 0, "there was room for everything");
  await house.signsIn(id);
  assert.deepEqual(seen(HERS), ALL);
});

test("the account goes to the one who began to sign in, not to the one who is open by then", async (t) => {
  const house = await home(t, { ben: "his" });
  let answer!: () => void;
  house.stremio.meanwhile = () => new Promise((done) => (answer = done));
  const signingIn = house.auth().signIn("else@home.example", "made up");
  await house.benOpens();
  await act(async () => {
    answer();
    await signingIn;
  });
  await settle();
  assert.equal(house.auth().user?._id, "ben");
  await house.annaOpens();
  assert.equal(house.auth().user?._id, "else");
});

test("signing out while Nuvio is in use takes nothing from anybody", async (t) => {
  const house = await home(t, { ben: "his" });
  await house.watches(HERS);
  await house.benOpens();
  await house.watches(HIS);

  await uses("nuvio");
  await act(() => setWatchlistAggregate([LATER]));
  await house.signsOut();
  assert.ok(button("Sign in"));
  assert.deepEqual(watchlistAllIds(), [LATER], "the list of the Nuvio account");

  await uses("stremio");
  await house.signsIn("ben");
  assert.deepEqual(seen(HIS), ALL);
  await house.annaOpens();
  await house.signsIn("anna");
  assert.deepEqual(seen(HERS), ALL);
});

test("connecting Stremio while Nuvio is in use signs in the one who is there afterwards", async (t) => {
  const house = await home(t, { ben: "hers" });
  await house.signsOut();
  await house.benOpens();
  await uses("nuvio");
  assert.ok(button("Connect Stremio"));

  await house.signsIn("anna");
  assert.ok(!button("Connect Stremio"), "the page does not say that it worked");
  assert.equal(house.auth().user, null, "Nuvio is in use");

  await uses("stremio");
  assert.equal(house.auth().user?._id, "anna");
});

test("setup cannot overwrite an account restore during validation or commit after leaving", async (t) => {
  const house = await home(t);
  await house.signsOut();
  house.stremio.meanwhile = async () => {
    localStorage.setItem(
      stremioSessionKey(house.anna),
      JSON.stringify({ authKey: "restored-key", user: { _id: "anna" } }),
    );
    window.dispatchEvent(new Event("harbor:session-restored"));
  };
  await act(() => house.auth().signIn("old@home.example", "test", undefined, () => true));
  assert.equal(house.auth().authKey, "restored-key");
  await act(() => house.auth().signInWithKey("old-key", () => true));
  assert.equal(house.auth().authKey, "restored-key");
  await house.signsOut();
  await assert.rejects(house.auth().signInWithKey("old-key", () => false));
  assert.equal(house.auth().authKey, null);
});
