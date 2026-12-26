import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { ReactNode } from "react";
import { turns } from "./helpers/flaky-service.ts";
import { openHarbor, openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { settle } from "./helpers/window-keys.tsx";

const { HarborAvatarSync } = await import("@/components/harbor-avatar-sync");
const { HarborNameSync } = await import("@/components/harbor-name-sync");
const { addToList, createList } = await import("@/lib/custom-lists");
const { applyRoster, readLocalRoster } = await import("@/lib/profile-sync/roster-store");
const { ProfileIdentitySync } = await import("@/lib/profile-identity-sync");
const { useProfiles } = await import("@/lib/profiles");
const { SettingsProfileBridge } = await import("@/lib/settings-profile-bridge");
const { saveFeaturedLists } = await import("@/lib/social/featured-lists");
const { syncProfileStats } = await import("@/lib/social/stats-sync");
const { useActivitySync } = await import("@/lib/social/use-activity-sync");
const { useFeaturedListsSync } = await import("@/lib/social/use-featured-sync");
const { recordOwnSharing } = await import("@/lib/social/watch-sharing");
const { reloadSession } = await import("@/lib/theme-auth");
const { useTogether } = await import("@/lib/together/provider");
const { recordWatchEvent } = await import("@/lib/watch-events");

type Page = { alias: string; photo: string | null; [part: string]: unknown };
type Now = { profiles: ReturnType<typeof useProfiles>; party: ReturnType<typeof useTogether> };

const session = (id: string) => ({ token: id, user: { id, username: id, handle: id } });

/** What Harbor always runs for the public page of whoever is open. */
function ownPage(tell: (now: Now) => void, more?: ReactNode) {
  function Watched() {
    useFeaturedListsSync();
    tell({ profiles: useProfiles(), party: useTogether() });
    return null;
  }
  return (
    <>
      <SettingsProfileBridge />
      <ProfileIdentitySync />
      <HarborAvatarSync />
      <HarborNameSync />
      <Watched />
      {more}
    </>
  );
}

/**
 * Two is open, and has a photo and own settings. One is the first profile, without a photo. Each
 * has a Harbor account, whose public page has another name than the profile here. `account`: the
 * one that One uses. `more` runs in Harbor too.
 */
async function twoPeople(t: TestContext, account = "one", more?: ReactNode) {
  const pages: Record<string, Page> = {
    one: { alias: "Captain One", photo: null },
    two: { alias: "Captain Two", photo: null },
  };
  let now!: Now;
  let held: { part: string; arrived: Promise<void> } | undefined;
  const stremio = { answers: true };
  const view = await openHarbor(
    ownPage((seen) => (now = seen), more),
    () => {
      const profile = { color: "#aa0000", passwordHash: null, hideContent: null, createdAt: 1 };
      const profiles = [
        { ...profile, id: "p-one", name: "One", avatar: null, isPrimary: true },
        { ...profile, id: "p-two", name: "Two", avatar: "https://a.test/2.png", isPrimary: false },
      ];
      Object.assign(profiles[1], { settingsLinked: false, shareStremioWith: null });
      const settings = { profilePromptInterval: "never", tmdbKey: "made-up" };
      const stored = {
        "harbor.profiles.v1": { profiles, activeId: "p-two" },
        "harbor.settings": settings,
        "harbor.settings.shared": settings,
        "harbor.settings.p-two": settings,
        "harbor.theme-session.p-one": session(account),
        "harbor.theme-session.p-two": session("two"),
      };
      for (const [name, value] of Object.entries(stored))
        localStorage.setItem(name, JSON.stringify(value));
      reloadSession(true);
      globalThis.fetch = (async (input: string, init?: RequestInit) => {
        const who = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "");
        const at = String(input).split("/themes/api/social")[1];
        if (held && String(input).includes(held.part)) {
          const { arrived } = held;
          held = undefined;
          await arrived;
        }
        if (stremio.answers && String(input).includes("/datastoreMeta"))
          return Response.json({ result: [] });
        if (!who || !at) return new Response("", { status: 503 });
        if (at === "/u/me/stats") pages[who].stats = JSON.parse(String(init!.body));
        else if (at === "/activity")
          pages[who].activity = JSON.parse(String(init!.body)).items.map(
            (item: { title: string }) => item.title,
          );
        else if (at.startsWith("/u/")) return Response.json(pages[at.slice(3)]);
        if (at === "/me/profile") Object.assign(pages[who], JSON.parse(String(init!.body)));
        if (at === "/profile/avatar") pages[who].photo = `of ${now.profiles.activeProfile!.name}`;
        if (at === "/profile/avatar/remove") pages[who].photo = null;
        const { photo } = pages[who];
        return Response.json({ ...pages[who], avatarUrl: photo && "https://harbor.test/1.webp" });
      }) as typeof fetch;
    },
  );
  t.after(view.unmount);
  await settle(500);
  assert.equal(pages.two.photo, "of Two");
  /** The next request to such an address arrives when the function that comes back is called. */
  const late = (part = "") => {
    let arrive!: () => void;
    held = { part, arrived: new Promise((done) => (arrive = done)) };
    return () =>
      act(async () => {
        arrive();
        await turns();
      });
  };
  const open = (id: string) => act(() => void now.profiles.selectProfile(id));
  /** Somebody lets others see what they watch. */
  const shares = (handle: string) =>
    act(() =>
      assert.ok(recordOwnSharing({ isOwner: true, handle, shareActivity: true, private: false })),
    );
  return { pages, stremio, late, open, shares, now: () => now, restart: view.restart };
}

const REMOVED: Record<string, (home: Awaited<ReturnType<typeof twoPeople>>) => void> = {
  "on this PC": (home) => home.now().profiles.deleteProfile("p-two"),
  "on another one": () => {
    const replaceWith = readLocalRoster().filter((p) => p.id !== "p-two");
    applyRoster({ replaceWith, dropLocalIds: ["p-two"], syncIdByLocalId: {} });
  },
};
for (const [where, remove] of Object.entries(REMOVED))
  test(`a profile that is removed ${where} while it is open leaves its public page and nothing here`, async (t) => {
    const home = await twoPeople(t);
    const kept = () => Object.keys(localStorage).filter((name) => name.includes("p-two"));
    assert.ok(kept().includes("harbor.settings.p-two"));
    await act(() => remove(home));
    await settle(500);
    assert.deepEqual(kept(), []);
    assert.deepEqual(home.pages, {
      one: { alias: "Captain One", photo: null },
      two: { alias: "Captain Two", photo: "of Two" },
    });
  });

for (const [account, whose] of [
  ["one", "an account of their own"],
  ["two", "the same account"],
])
  test(`the first person is opened, with ${whose}, and the public name stays`, async (t) => {
    const home = await twoPeople(t, account);
    const { alias } = home.pages[account];
    await home.open("p-one");
    await settle(500);
    assert.equal(home.pages[account].alias, alias);
    const names = home.now().profiles.profiles.map((p) => p.name);
    assert.deepEqual(names, [alias, "Two"]);

    await act(() => home.now().profiles.updateProfile("p-one", { name: "Uno" }));
    await settle(500);
    assert.equal(home.pages[account].alias, "Uno", "a new name goes there");
  });

test("who is opened at every start keeps their public page, whoever was here last", async (t) => {
  const home = await twoPeople(t);
  home.pages.one.photo = "from another PC";
  const settings = { profilePromptInterval: "never", defaultProfileId: "p-one" };
  localStorage.setItem("harbor.settings.shared", JSON.stringify(settings));
  await home.restart();
  await settle(500);
  assert.equal(home.now().profiles.activeId, "p-one");
  assert.deepEqual(home.pages, {
    one: { alias: "Captain One", photo: "from another PC" },
    two: { alias: "Captain Two", photo: "of Two" },
  });
});

test("the profiles of a Nuvio account keep the name that was typed for a party", async (t) => {
  let now!: Now;
  const { unmount } = await openWithNuvio(
    ownPage((seen) => (now = seen)),
    () => {
      const family = nuvioFamily();
      localStorage.setItem("harbor.theme-session.nuvio", JSON.stringify(session("one")));
      reloadSession(true);
      const others = globalThis.fetch;
      globalThis.fetch = (async (input: string, init?: RequestInit) =>
        String(input).includes("/themes/api/social")
          ? Response.json({ alias: "Captain One" })
          : others(input, init)) as typeof fetch;
      return family;
    },
  );
  t.after(unmount);
  await settle(500);
  assert.equal(now.party.displayName, "Captain One");
  await act(() => now.party.setDisplayName("Robin"));
  await act(() => void now.profiles.selectProfile("nuvio-2"));
  await settle(500);
  assert.deepEqual([now.profiles.activeId, now.party.displayName], ["nuvio-2", "Robin"]);
});

test("a list that somebody changed goes to their own public page only", async (t) => {
  const home = await twoPeople(t);
  const film = (id: string) => ({ id, name: id, poster: "", type: "movie" });
  const names = (who: string) =>
    (home.pages[who].featuredLists as { items: { name: string }[] }[]).map((list) =>
      list.items.map((item) => item.name),
    );
  home.pages.one.featuredLists = [{ id: "1", name: "Mine", items: [film("tt1")] }];
  home.pages.two.featuredLists = [{ id: "2", name: "Best", items: [film("tt2")] }];
  const best = createList("Best")!;
  await act(() => void addToList(best, film("tt2")));
  // When Two is opened, Harbor sees that the public one was made from it.
  for (const who of ["p-one", "p-two"]) {
    await home.open(who);
    await settle(2000);
  }
  await act(() => void addToList(best, film("tt3")));
  await settle(2000);
  assert.deepEqual(names("two"), [["tt2", "tt3"]]);

  // The next change comes while the last one is still under way.
  await act(() => void addToList(best, film("tt4")));
  let arrive = home.late("/me/profile");
  await settle(2000);
  await act(() => void addToList(best, film("tt5")));
  await settle(2000);
  await arrive();
  await settle(500);
  const all = ["tt2", "tt3", "tt4", "tt5"];
  assert.deepEqual(names("two"), [all]);

  // One is opened while the lists of Two are read, and then while their posters are.
  for (const [part, id] of [
    ["/u/two", "tt6"],
    ["themoviedb", "tmdb:movie:7"],
  ]) {
    await act(() => void addToList(best, film(id)));
    arrive = home.late(part);
    await settle(2000);
    await home.open("p-one");
    await arrive();
    await settle(5000);
    assert.deepEqual([names("one"), names("two")], [[["tt1"]], [all]], part);
    await home.open("p-two");
    await settle(5000);
    assert.deepEqual(names("two"), [[...all, id]]);
    all.push(id);
  }

  // The lists are taken off the page while the last change is still under way.
  await act(() => void addToList(best, film("tt8")));
  arrive = home.late("/me/profile");
  await settle(2000);
  const taken = saveFeaturedLists([], true);
  await settle();
  await arrive();
  await act(() => taken);
  assert.deepEqual(names("two"), []);
});

test("the numbers of somebody go to their own public page, and only when they are all there", async (t) => {
  const home = await twoPeople(t);
  await home.shares("two");
  home.stremio.answers = false;
  await act(() => syncProfileStats("made-up", 3));
  assert.deepEqual(home.pages.two.stats, { mangaRead: 3 });
  home.stremio.answers = true;
  await act(() => syncProfileStats("made-up", 3));
  const watched = { watched: 0, moviesWatched: 0, episodesWatched: 0, minutesWatched: 0 };
  assert.deepEqual(home.pages.two.stats, { mangaRead: 3, ...watched });

  const arrive = home.late();
  const sent = syncProfileStats("made-up", 4);
  await home.open("p-one");
  await home.shares("one");
  await arrive();
  await sent;
  const manga = ["one", "two"].map((who) => home.pages[who].stats as { mangaRead: number });
  assert.deepEqual([manga[0], manga[1].mangaRead], [undefined, 3]);
});

function Activity() {
  useActivitySync();
  return null;
}

test("what somebody has watched goes onto their own public page only", async (t) => {
  const home = await twoPeople(t, "one", wholePage(<Activity />));
  await act(() => recordWatchEvent({ id: "tt1", type: "movie", name: "A film", at: Date.now() }));
  await home.shares("two");
  await settle(3000);
  assert.deepEqual(home.pages.two.activity, ["A film"]);
  await home.open("p-one");
  await home.shares("one");
  await settle(3000);
  assert.deepEqual(home.pages.one.activity, []);
});
