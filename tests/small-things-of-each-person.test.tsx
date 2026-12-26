import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { useState, type ReactNode } from "react";
import { json } from "./helpers/flaky-service.ts";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { settle } from "./helpers/window-keys.tsx";

const { setMovieWatchedLocal } = await import("@/lib/movie-watched");
const { setLibraryMembership } = await import("@/lib/library-action");
const { useProfiles } = await import("@/lib/profiles");
const { runPull, runPush } = await import("@/lib/profile-sync/engine");
const { registerRosterSection } = await import("@/lib/profile-sync/roster-section");
const { getPartyInviteState, refreshPartyInvites } =
  await import("@/lib/social/party-invite-store");
const { useLibraryWatchedBreakdown } = await import("@/lib/social/stats-sync");
const { stremioSessionKey } = await import("@/lib/stremio-session");
const { prepareLocalRemoval, subscribeWatchlist, toggleWatchlist, watchlistHas } =
  await import("@/lib/watchlist");
const { useWhoIsThere } = await import("@/lib/who-is-there");
const { currentAuthor } = await import("@/lib/theme-auth");
const { useBpAddonRow } = await import("@/views/big-picture/addons/use-bp-addon-row");
const { useMentionSuggest } = await import("@/views/profile/mention-picker");
const { ProfileHoverCard } = await import("@/views/profile/user-hover-card");
const { LibraryActionButton } = await import("@/views/detail/library-action-button");

type Person = "anna" | "ben";
let households = 0;
const film = { id: "tt9200001", type: "movie", name: "A film" };

/** Anna and Ben each have a Harbor account and one of Stremio, and both have saved `film`. Anna is there and has `page` open. `answer` is the net. */
async function household(
  t: TestContext,
  page: ReactNode,
  answer: (address: string, of: Person | null, body: any) => unknown = () => ({}),
) {
  households += 1;
  const ids = { anna: `s-anna-${households}`, ben: `s-ben-${households}` };
  const waiting: (() => void)[] = [];
  let profiles!: ReturnType<typeof useProfiles>;
  function House() {
    profiles = useProfiles();
    return wholePage(page);
  }
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const token = new Headers(init?.headers).get("Authorization") ?? "";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    const of = /anna|ben/.exec(token + (body.authKey ?? ""))?.[0] as Person | undefined;
    const reply = await answer(String(input), of ?? null, body);
    return reply instanceof Response ? reply : json(reply);
  }) as typeof fetch;
  const view = await openHarbor(<House />, () => {
    localStorage.clear();
    const people = (["anna", "ben"] as const).map((name) => ({
      id: ids[name],
      name,
      avatar: null,
      color: "#888888",
      createdAt: 1,
      kid: null,
      passwordHash: null,
      isPrimary: name === "anna",
      shareStremioWith: null,
    }));
    localStorage.setItem(
      "harbor.profiles.v1",
      JSON.stringify({ profiles: people, activeId: ids.anna }),
    );
    for (const name of ["anna", "ben"] as const) {
      const user = { id: ids[name], username: name, handle: name };
      const account = { token: `made-up-${name}`, refresh: "made-up", refreshedAt: Date.now() };
      const stremio = { authKey: `key-${name}`, user: { _id: ids[name], email: "" } };
      localStorage.setItem(stremioSessionKey(ids[name]), JSON.stringify(stremio));
      localStorage.setItem(`harbor.watchlist.aggregate.v1.${ids[name]}`, JSON.stringify([film.id]));
      localStorage.setItem(
        `harbor.theme-session.${ids[name]}`,
        JSON.stringify({ ...account, user }),
      );
    }
    window.dispatchEvent(new CustomEvent("harbor:active-profile-changed"));
  });
  t.after(view.unmount);
  return {
    ids,
    choosesBen: async () => {
      await act(() => void profiles.selectProfile(ids.ben));
      await settle(300);
    },
    /** An answer that comes when the test says so. */
    held: () => new Promise<void>((done) => waiting.push(done)),
    waits: () => waiting.length,
    answers: async (first = waiting.length) => {
      await act(() => waiting.splice(0, first).forEach((done) => done()));
      await settle(300);
    },
  };
}

const shown = () => document.body.textContent!;

test("friends that can be mentioned are those of whoever is there", async (t) => {
  const drawn: string[] = [];
  function Note() {
    const { options } = useMentionSuggest("@", 1);
    const names = options.map((friend) => friend.alias).join();
    drawn.push(`${currentAuthor()?.handle}: ${names}`);
    return names;
  }
  const house = await household(t, <Note />, (address, of) =>
    address.endsWith("/social/friends") ? [{ handle: `f-${of}`, alias: `Friend of ${of}` }] : {},
  );
  await settle(300);
  assert.equal(shown(), "Friend of anna");
  await house.choosesBen();
  assert.equal(shown(), "Friend of ben");
  assert.ok(!drawn.includes("ben: Friend of anna"), "not for a moment either");
});

test("a card tells whether somebody is a friend of whoever is there", async (t) => {
  const anchor = { top: 0, bottom: 10, left: 0, right: 10, width: 10, height: 10 } as DOMRect;
  // It opens anew when somebody points at the name again.
  const Card = () => (
    <ProfileHoverCard
      key={useWhoIsThere()}
      handle="carl"
      anchor={anchor}
      onEnter={() => {}}
      onLeave={() => {}}
    />
  );
  const house = await household(t, <Card />, async (address, of) => {
    if (address.endsWith("/badges")) return [];
    if (!address.endsWith("/u/carl")) return {};
    if (of === "ben") await house.held();
    return { handle: "carl", alias: `Carl for ${of}` };
  });
  await settle(300);
  const sees = () => ["anna", "ben"].filter((name) => shown().includes(`Carl for ${name}`));
  assert.deepEqual(sees(), ["anna"]);
  await house.choosesBen();
  assert.deepEqual(sees(), []);
  await house.answers();
  assert.deepEqual(sees(), ["ben"]);
});

test("an invitation is for who got it", async (t) => {
  let away = false;
  const house = await household(t, null, (address, of) => {
    if (!address.endsWith("/parties/invites")) return {};
    if (away) return new Response("", { status: 503 });
    return { pending: [{ id: `from-${of}` }], recent: [] };
  });
  const pending = () => getPartyInviteState().pending.map(({ id }) => id);
  await act(() => refreshPartyInvites());
  assert.deepEqual(pending(), ["from-anna"]);
  away = true;
  await house.choosesBen();
  assert.deepEqual(pending(), []);
});

test("invitations are asked for anew while those of the one before are on their way", async (t) => {
  let slow = true;
  const house = await household(t, null, async (address, of) => {
    if (!address.endsWith("/parties/invites")) return {};
    if (slow) await house.held();
    return { pending: [{ id: `from-${of}` }], recent: [] };
  });
  await act(() => void refreshPartyInvites());
  await settle();
  assert.equal(house.waits(), 1);
  await house.choosesBen();
  slow = false;
  assert.equal(house.waits(), 2);
  // Hers comes first, and he still waits for his own.
  await house.answers(1);
  await house.answers();
  const { pending, loading, error } = getPartyInviteState();
  assert.deepEqual([pending.map(({ id }) => id), loading, error], [["from-ben"], false, null]);
});

test("the numbers on a page are those of whoever is there", async (t) => {
  const drawn: string[] = [];
  function Numbers() {
    // Seen before the numbers are counted.
    useState(() => setMovieWatchedLocal("tt9100001", true));
    const { ready, moviesWatched } = useLibraryWatchedBreakdown(null, true);
    drawn.push(`${useWhoIsThere().includes("ben") ? "ben" : "anna"} ${moviesWatched}`);
    return ready ? String(moviesWatched) : "";
  }
  const house = await household(t, <Numbers />);
  await settle(300);
  const hers = shown();
  assert.notEqual(hers, "0");
  await house.choosesBen();
  assert.equal(shown(), "0");
  assert.ok(!drawn.includes(`ben ${hers}`), "not for a moment either");
});

test("Big Picture shows the add-ons of whoever is there", async (t) => {
  function Row() {
    useState(() => {
      const manifest = {
        id: "hers",
        name: "Hers",
        version: "1",
        catalogs: [],
        resources: [],
        types: [],
      };
      const addon = {
        id: "hers",
        transportUrl: "https://a.example/manifest.json",
        installedAt: 1,
        manifest,
      };
      const { activeId } = JSON.parse(localStorage.getItem("harbor.profiles.v1")!);
      // They are on this PC only.
      localStorage.clear();
      localStorage.setItem(`harbor.installed-addons.${activeId}`, JSON.stringify([addon]));
    });
    return useBpAddonRow()
      .entries.map((entry) => entry.name)
      .join();
  }
  const house = await household(t, <Row />);
  await settle(300);
  assert.equal(shown(), "Hers");
  await house.choosesBen();
  assert.equal(shown(), "");
});

for (const stays of [true, false])
  test(`what somebody changed goes to ${stays ? "their account" : "nobody else's"}`, async (t) => {
    const sent: string[] = [];
    let away = false;
    registerRosterSection();
    const house = await household(t, null, (address, of) => {
      if (away) return new Response("", { status: 503 });
      if (address.endsWith("/sync/v1/push")) sent.push(String(of));
      return { docs: [], results: [] };
    });
    assert.deepEqual(await runPull(), { ok: true, firstPull: true });
    if (!stays) {
      // What she changed waits. Ben's own state can not be read.
      away = true;
      await house.choosesBen();
      assert.equal((await runPull()).ok, false);
      away = false;
    }
    await runPush();
    assert.deepEqual(sent, stays ? ["anna"] : []);
  });

/** The Stremio account of Anna answers when the test says so. */
async function slowAccount(t: TestContext, page: ReactNode = null) {
  const house: Awaited<ReturnType<typeof household>> = await household(
    t,
    page,
    async (address, of) => {
      if (!address.includes("/datastore")) return {};
      if (of === "anna") await house.held();
      return { result: address.endsWith("Put") ? { success: true } : [] };
    },
  );
  return house;
}

test("a title that is saved is not marked as saved by the next person", async (t) => {
  const house = await slowAccount(t);
  await act(() => void toggleWatchlist({ ...film, id: "tt9200002" }));
  await settle();
  assert.ok(house.waits() > 0);
  await house.choosesBen();
  for (let step = 0; step < 4; step += 1) await house.answers();
  assert.equal(watchlistHas("tt9200002"), false);
});

for (const stays of [true, false])
  test(`a title goes from the list and the marks of who took it off, ${stays}`, async (t) => {
    const house = await household(t, null);
    const people = [house.ids.anna, house.ids.ben];
    const lists = ["harbor.watchlist.v1", "harbor.watchlist.aggregate.v1"];
    const left = () =>
      lists.map((list) =>
        people.map((person) => JSON.parse(localStorage.getItem(`${list}.${person}`)!).length),
      );
    const takesOff = prepareLocalRemoval([film.id]);
    if (!stays) await house.choosesBen();
    for (const list of lists)
      for (const person of people)
        localStorage.setItem(`${list}.${person}`, JSON.stringify([film.id]));
    let told = 0;
    t.after(subscribeWatchlist(() => (told += 1)));
    await act(takesOff);
    assert.deepEqual(left(), [
      [0, 1],
      [0, 1],
    ]);
    // What is on the page of whoever stays has to hear of it.
    assert.equal(told > 0, stays);
  });

for (const [how, takesOff] of [
  ["on its card", () => toggleWatchlist(film)],
  ["on its page", () => setLibraryMembership(film, false, "library")],
] as const)
  test(`a title taken off ${how} stays marked as saved by the next person`, async (t) => {
    const house = await slowAccount(t);
    await act(() => void takesOff());
    await settle();
    assert.ok(house.waits() > 0);
    await house.choosesBen();
    assert.equal(watchlistHas(film.id), true);
    for (let step = 0; step < 4; step += 1) await house.answers();
    assert.equal(watchlistHas(film.id), true);
    const marked = (["anna", "ben"] as const).map((name) =>
      localStorage.getItem(`harbor.watchlist.aggregate.v1.${house.ids[name]}`)!.includes(film.id),
    );
    assert.deepEqual(marked, [false, true]);
  });

test("where a title is saved by default is what each has chosen", async (t) => {
  const button = (
    <LibraryActionButton
      input={film}
      inWatchlist={false}
      canDrop={false}
      onDrop={() => {}}
      syncLabel=""
    />
  );
  const house = await slowAccount(t, button);
  const chosen = (name: Person) => `harbor.libraryAddScope.v1.${house.ids[name]}`;
  localStorage.setItem(chosen("ben"), "all");
  await act(() => document.querySelector<HTMLButtonElement>("button:not([aria-label])")!.click());
  await settle();
  assert.ok(house.waits() > 0);
  await house.choosesBen();
  for (let step = 0; step < 4; step += 1) await house.answers();
  assert.equal(localStorage.getItem(chosen("ben")), "all");
  assert.equal(localStorage.getItem(chosen("anna")), "library");
});
