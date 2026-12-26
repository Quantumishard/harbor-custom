import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";

const ACCOUNT = "11111111-2222-4333-8444-555555555555";
const OTHER_ACCOUNT = "99999999-8888-4777-8666-555555555555";

const profile = (place: number) => ({
  id: `p${place}`,
  user_id: ACCOUNT,
  profile_index: place,
  name: `${place}`,
  uses_primary_addons: false,
});
type Profile = ReturnType<typeof profile>;
const searches = (place: number) => `harbor.search.recent.nuvio-${place}`;
const settled = () => new Promise((done) => setTimeout(done, 20));

/** Harbor's own modules in a page of their own; the cloud knows the profiles and the add-ons of 2. */
async function nuvio() {
  const { window } = new JSDOM("", { url: "http://localhost/" });
  const cloud = {
    people: [profile(1), profile(2)],
    addons: [{ url: "https://addon.test/manifest.json", name: "Theirs" }],
  };
  Object.assign(globalThis, {
    window,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    CustomEvent: window.CustomEvent,
    StorageEvent: window.StorageEvent,
    fetch: async (url: string, init?: RequestInit) => {
      const asks = (path: string) => String(url).includes(path);
      const sent = typeof init?.body === "string" ? JSON.parse(init.body) : {};
      if (asks("sync_push_profiles"))
        cloud.people = sent.p_profiles.map((p: Profile) => ({ ...profile(p.profile_index), ...p }));
      if (asks("sync_delete_profile_data"))
        cloud.people = cloud.people.filter((p) => p.profile_index !== sent.p_profile_id);
      const answer = asks("sync_pull_profiles")
        ? cloud.people
        : asks("/addons?profile_id=eq.2")
          ? cloud.addons
          : [];
      return Response.json(answer, { headers: { "Content-Range": "*/0" } });
    },
  });
  localStorage.setItem("harbor.account-provider", "nuvio");
  const client = await import("../src/lib/nuvio/nuvio-client.ts");
  client.saveNuvioState({
    session: {
      access_token: "token",
      refresh_token: "refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: "bearer",
      user: { id: ACCOUNT },
    },
    profiles: cloud.people,
    activeProfileIndex: 2,
    lastSyncedAt: Date.now(),
  } as never);
  return {
    cloud,
    client,
    sync: await import("../src/lib/nuvio/nuvio-sync.ts"),
    profiles: await import("../src/lib/nuvio/nuvio-profiles.ts"),
    films: await import("../src/lib/movie-watched.ts"),
    flags: await import("../src/lib/watched-flag.ts"),
    episodes: await import("../src/lib/manual-watched.ts"),
    going: await import("../src/lib/local-cw.ts"),
    resume: await import("../src/lib/resume.ts"),
    queue: await import("../src/lib/queue.ts"),
  };
}

const harbor = nuvio();

/** These profiles are here, the second one open, and those are in the account. */
async function have(here: Profile[], there = here) {
  const { cloud, client } = await harbor;
  client.updateNuvioState({ profiles: here as never, activeProfileIndex: 2 });
  cloud.people = there;
}

/** Asks the account who is in it. */
async function pull(here: Profile[], there: Profile[]) {
  const { profiles } = await harbor;
  await have(here, there);
  for (const place of [1, 2]) localStorage.setItem(searches(place), "[]");
  let addonsRead = 0;
  const hear = () => (addonsRead += 1);
  window.addEventListener("harbor:nuvio-addons-changed", hear);
  await profiles.pullNuvioProfiles();
  await settled();
  window.removeEventListener("harbor:nuvio-addons-changed", hear);
  return { kept: [1, 2].filter((place) => localStorage.getItem(searches(place))), addonsRead };
}

/** What the profile that is open puts on each of its lists, and what it finds of `who` there. */
async function lists() {
  const { films, flags, episodes, going, resume, queue } = await harbor;
  const film = (id: string) => ({ id, type: "movie", name: id });
  // Later than every answer of this cloud, which knows no progress: else it counts as removed there.
  const now = { positionMs: 1e5, durationMs: 9e6, t: Date.now() + 6e5 };
  return {
    all: ["film", "flag", "episode", "going on", "place", "queue"],
    use: (who = 1) => {
      films.setMovieWatchedLocal(`tt${who}1`, true);
      flags.setWatchedFlag(`tt${who}2`, true);
      episodes.setManualWatched(`tt${who}3`, 1, 1, true);
      going.saveLocalCw({ ...film(`tt${who}4`), ...now } as never);
      const none = undefined;
      resume.saveResumeMs(`tt${who}5`, 1e5, none, none, none, 0.5, "nuvio", "default");
      queue.queueAdd(film(`tt${who}6`) as never);
    },
    seen: (who = 1) =>
      [
        films.isMovieWatchedLocal(`tt${who}1`) && "film",
        flags.isWatchedFlagged(`tt${who}2`) && "flag",
        episodes.isManuallyWatched(`tt${who}3`, 1, 1) && "episode",
        going.listLocalCw().some(({ id }) => id === `tt${who}4`) && "going on",
        resume.readResumeEntry(`tt${who}5`) && "place",
        queue.getQueueStartItem()?.meta.id === `tt${who}6` && "queue",
      ].filter(Boolean),
  };
}

test("who gets the place of a removed Nuvio profile begins with nothing", async () => {
  const { cloud, sync, profiles } = await harbor;
  const { all, use, seen } = await lists();
  use();
  assert.equal((await sync.fetchNuvioAddons(2)).length, 1);
  profiles.setActiveNuvioProfile(1);
  use();
  localStorage.setItem(searches(1), '["heat"]');
  localStorage.setItem(searches(2), '["a gift for One"]');
  const elsewhere = `harbor.moviewatched.nuvio.v2.${OTHER_ACCOUNT}.slot.2`;
  localStorage.setItem(elsewhere, '["tt1"]');

  await profiles.deleteNuvioProfile(2);
  cloud.addons = [];
  assert.equal(localStorage.getItem(searches(2)), null);
  assert.deepEqual(seen(), all, "the profile that is open keeps its own");
  assert.ok(localStorage.getItem(searches(1)));
  assert.ok(localStorage.getItem(elsewhere), "nor does another account lose anything");

  localStorage.setItem(searches(2), '["left by an older Harbor"]');
  await profiles.createNuvioProfile({ name: "New" });
  assert.equal(localStorage.getItem(searches(2)), null);
  profiles.setActiveNuvioProfile(2);
  assert.deepEqual(seen(), []);
  assert.deepEqual(await sync.fetchNuvioAddons(2), []);

  use();
  await profiles.deleteNuvioProfile(2);
  assert.equal(profiles.getActiveNuvioProfile()?.profile_index, 1);
  assert.deepEqual(seen(), all, "the profile that opens instead has its own");
  await profiles.createNuvioProfile({ name: "Newer" });
  profiles.setActiveNuvioProfile(2);
  assert.deepEqual(seen(), []);
});

test("when the open Nuvio profile goes, the add-ons of the next one are read", async () => {
  const { profiles } = await harbor;
  await settled();
  let told = 0;
  window.addEventListener("harbor:nuvio-addons-changed", () => (told += 1));
  await profiles.createNuvioProfile({ name: "Third", profileIndex: 3 });
  await profiles.deleteNuvioProfile(3);
  await settled();
  assert.equal(told, 0, "another profile's add-ons are nobody's concern");
  await profiles.deleteNuvioProfile(2);
  assert.equal(profiles.getActiveNuvioProfile()?.profile_index, 1);
  await settled();
  assert.equal(told, 1);
});

test("a Nuvio profile that was removed on another device leaves nothing here either", async () => {
  const both = [profile(1), profile(2)];
  assert.deepEqual(await pull(both, [profile(1)]), { kept: [1], addonsRead: 1 });
  assert.deepEqual(await pull(both, both), { kept: [1, 2], addonsRead: 0 });
});

test("the add-ons are read again when another device changed whose the open profile uses", async () => {
  const both = [profile(1), profile(2)];
  const shared = [both[0], { ...both[1], uses_primary_addons: true }];
  assert.deepEqual(await pull(both, shared), { kept: [1, 2], addonsRead: 1 });
});

test("a Nuvio profile the cloud's answer cannot know keeps what it has", async () => {
  const { client, profiles } = await harbor;
  assert.deepEqual((await pull([profile(1), profile(2)], [])).kept, [1, 2], "that is no answer");

  await have([profile(1)]);
  const answers = globalThis.fetch;
  let arrive = () => {};
  globalThis.fetch = async (...question) => {
    const answer = await answers(...question);
    await new Promise<void>((arrived) => (arrive = arrived));
    return answer;
  };
  const pulled = profiles.pullNuvioProfiles();
  globalThis.fetch = answers;
  assert.equal(await profiles.createNuvioProfile({ name: "New" }), 2);
  localStorage.setItem(searches(2), "[]");
  arrive();
  await pulled;
  assert.ok(localStorage.getItem(searches(2)), "it was made after the question");
  assert.equal(client.loadNuvioState().profiles.length, 2);
});

test("making the first Nuvio profile takes nothing away while the others are unknown", async () => {
  const { profiles } = await harbor;
  await have([]);
  localStorage.setItem(searches(1), "[]");
  await profiles.createNuvioProfile({ name: "One", profileIndex: 1 });
  assert.ok(localStorage.getItem(searches(1)));
});

test("two Nuvio profiles that change places take their lists along", async () => {
  const { profiles } = await harbor;
  const { all, use, seen } = await lists();
  await have([profile(1), profile(2)]);
  profiles.setActiveNuvioProfile(1);
  localStorage.setItem("harbor.nuvio.library.cursor.of.slot.1", "7");
  const link = "harbor.nuvio.manifest_cache.v1.https://addon.test/v1.2";
  localStorage.setItem(link, "{}");
  use(1);
  profiles.setActiveNuvioProfile(2);
  await settled();
  use(2);
  localStorage.setItem("harbor.mangaread.v1.nuvio-2.bucket.7", "[]");
  const waits = (place: number) => `harbor.nuvio.pending-sync.v1.${ACCOUNT}.slot.${place}`;
  localStorage.setItem(waits(2), '[{"row":{"profile_id":2}}]');

  // Looked at in the moment that shows it: this cloud knows no progress and soon takes that back.
  let found: unknown;
  const look = () => (found = [seen(2), seen(1)]);
  window.addEventListener("harbor:nuvio-state-changed", look, { once: true });
  assert.equal(await profiles.transferPrimaryNuvioProfile(2), true);
  assert.equal(profiles.getActiveNuvioProfile()?.profile_index, 1);
  assert.deepEqual(found, [all, []]);
  assert.ok(localStorage.getItem("harbor.mangaread.v1.nuvio-1.bucket.7"));
  assert.equal(localStorage.getItem("harbor.mangaread.v1.nuvio-2.bucket.7"), null);
  assert.equal(localStorage.getItem(waits(1)), '[{"row":{"profile_id":1}}]');
  const library = localStorage.getItem("harbor.nuvio.library.cursor.of.slot.1");
  assert.equal(library, "7", "the library stays, as it does in the cloud");
  assert.ok(localStorage.getItem(link), "a link that ends in .2 belongs to nobody");
  profiles.setActiveNuvioProfile(2);
  assert.deepEqual([seen(1), seen(2)], [all, []]);
});

test("a change of places that fails half way leaves both as they were", async () => {
  const { client, profiles } = await harbor;
  client.saveNuvioState({ ...client.loadNuvioState(), activeProfileIndex: 1 });
  localStorage.setItem("harbor.search.recent.nuvio-1", '["only One searched"]');
  localStorage.removeItem("harbor.search.recent.nuvio-2");
  // This cloud knows no progress, and Harbor takes its word for that in any case.
  const other = /nuvio\.state|localcw|watch_progress/;
  const kept = () =>
    Object.fromEntries(Object.entries({ ...localStorage }).filter(([name]) => !other.test(name)));
  const before = kept();

  const storage = window.Storage.prototype;
  const write = storage.setItem;
  const written: string[] = [];
  storage.setItem = function (name, value) {
    if (name === "harbor.mangaread.v1.nuvio-2.bucket.7" && written.push(name) === 1)
      throw new Error("The storage is full");
    write.call(this, name, value);
  };
  try {
    assert.equal(await profiles.transferPrimaryNuvioProfile(2), false);
  } finally {
    storage.setItem = write;
  }
  assert.equal(written.length, 1);
  assert.deepEqual(kept(), before);
});
