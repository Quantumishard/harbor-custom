import assert from "node:assert/strict";
import test from "node:test";
import { useEffect } from "react";
import { openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";
import { act } from "./helpers/picker-dom.tsx";
import { later, settle } from "./helpers/window-keys.tsx";

const { addEBookBookmark, loadEBookAnnotations, loadEBookBookmarks, saveEBookAnnotation } =
  await import("@/lib/ebook/reader-state");
const { notebookKey, parseNotebook, saveNotebook } = await import("@/lib/games/game-notes");
const { listLocalCw } = await import("@/lib/local-cw");
const { addMangaBookmark, listMangaBookmarks } = await import("@/lib/manga-bookmarks");
const { listMangaProgress, recordMangaProgress } = await import("@/lib/manga-progress");
const { markMetaWatched } = await import("@/lib/mark-watched");
const { MediaFavoritesProvider, useMediaFavorites } = await import("@/lib/media-favorites");
const { watchedProviderWrites } = await import("@/lib/media-provider-actions");
const { isMovieWatchedLocal } = await import("@/lib/movie-watched");
const { signInWithEmailPassword, signOutNuvio } = await import("@/lib/nuvio/nuvio-auth");
const { getNuvioAccountId, loadNuvioState } = await import("@/lib/nuvio/nuvio-client");
const { nuvioKidOf } = await import("@/lib/nuvio/nuvio-profiles");
const { readCachedNuvioLibrary } = await import("@/lib/nuvio/nuvio-library");
const { startNuvioMutationRetry } = await import("@/lib/nuvio/nuvio-sync");
const { readPlayback, savePlayback } = await import("@/lib/playback-history");
const { useProfiles } = await import("@/lib/profiles");
const { readResumeMs, saveResumeMs } = await import("@/lib/resume");
const { toggleWatchlist } = await import("@/lib/watchlist");

type Family = ReturnType<typeof nuvioFamily>;

const CHILD = { age: 7, curfewMinutes: 60, parentPinHash: "a hash" };
const film = (id: string) => ({ id, type: "movie", name: id }) as never;

let favorites!: ReturnType<typeof useMediaFavorites>;
let people!: ReturnType<typeof useProfiles>;

function Harbor() {
  favorites = useMediaFavorites();
  people = useProfiles();
  useEffect(startNuvioMutationRetry, []);
  return null;
}

/** One and Two share this PC; Two is a child. */
async function atHome(run: (family: Family, restart: () => Promise<void>) => Promise<void>) {
  const page = (
    <MediaFavoritesProvider>
      <Harbor />
    </MediaFavoritesProvider>
  );
  const { family, restart, unmount } = await openWithNuvio(page, () => {
    const family = nuvioFamily({ one: "1111" });
    localStorage.setItem("harbor.nuvio.kid.2", JSON.stringify(CHILD));
    localStorage.setItem("harbor.nuvio.locked-tabs.2", '["addons"]');
    return family;
  });
  try {
    await run(family, restart);
  } finally {
    await unmount();
  }
}

async function open(place: number) {
  await act(() => people.selectProfile(`nuvio-${place}`));
  await settle();
}

/** Somebody uses Harbor for an evening: everything here is kept on this PC. */
async function anEvening(place: number) {
  await open(place);
  const who = `nuvio-${place}`;
  const id = `tt${place}`;
  await act(async () => {
    favorites.toggle(film(id));
    const chapter = { chapterId: "c", chapterLabel: "One", chapterTitle: "One" };
    addEBookBookmark(who, { ...chapter, bookId: "book", line: 3, preview: "Once" });
    saveEBookAnnotation(who, "book", { ...chapter, text: "Once", body: "a note" } as never);
    const page = { ...chapter, title: "M", chapterNumber: "1", page: 3, totalPages: 9 };
    addMangaBookmark(who, { ...page, mangaId: "manga" });
    recordMangaProgress(who, { ...page, id: "manga", updatedAt: Date.now() });
    await saveNotebook(who, "game", null, [{ id: "n", title: "a note", body: "" } as never]);
    savePlayback(id, { title: id, url: "https://a.example/x", addonId: "a" } as never);
    saveResumeMs(id, 10_000);
    await markMetaWatched(film(`seen${place}`));
  });
  await later(5);
}

/** What somebody finds who opens Harbor. */
function finds(place: number, who = `nuvio-${place}`) {
  const id = `tt${place}`;
  return {
    favorites: favorites.count,
    books: [loadEBookBookmarks(who, "book").length, loadEBookAnnotations(who, "book").length],
    manga: [listMangaBookmarks(who).length, listMangaProgress(who).length],
    notes: parseNotebook(localStorage.getItem(notebookKey(who, "game"))).notes.length,
    played: readPlayback(id)?.title ?? null,
    resume: readResumeMs(id),
    watched: isMovieWatchedLocal(`seen${place}`),
  };
}

const everything = (place: number) => ({
  favorites: 1,
  books: [1, 1],
  manga: [1, 1],
  notes: 1,
  played: `tt${place}`,
  resume: 10_000,
  watched: true,
});
const nothing = {
  favorites: 0,
  books: [0, 0],
  manga: [0, 0],
  notes: 0,
  played: null,
  resume: 0,
  watched: false,
};

async function signOut() {
  await act(() => signOutNuvio());
  await settle();
}

async function signIn() {
  await act(async () => {
    const { ok } = await signInWithEmailPassword("somebody@home.example", "secret");
    assert.ok(ok);
  });
  await later(5);
}

const names = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!);

test("who signs out and in again finds everything that only this PC has", async () => {
  await atHome(async (_family, restart) => {
    await anEvening(1);
    await anEvening(2);
    assert.deepEqual(finds(2), everything(2));
    await signOut();
    await restart();
    await signIn();
    for (const place of [1, 2]) {
      await open(place);
      assert.deepEqual(finds(place), everything(place), `person ${place}`);
    }
    assert.equal(loadNuvioState().left, undefined, "nobody has left any more");
    assert.deepEqual(nuvioKidOf(2), CHILD, "the child is one still");
    assert.deepEqual(people.activeProfile?.lockedTabs, ["addons"]);
  });
});

test("what waited for the account when somebody signed out is sent after the next sign-in", async () => {
  await atHome(async (family) => {
    await open(2);
    family.answers = () => false;
    await act(() => markMetaWatched(film("tt5")));
    await act(() => toggleWatchlist(film("tt6")));
    await later(5);
    await signOut();
    family.answers = () => true;
    family.asked.length = 0;
    await later(120);
    assert.deepEqual(
      family.asked.filter((command) => command.startsWith("sync_")),
      [],
      "nobody asks the account while nobody is signed in",
    );
    await signIn();
    await open(2);
    await later(5);
    assert.deepEqual([family.of(2).watched, family.listed(2)], [["tt5"], ["tt6"]]);
  });
});

test("nobody sees any of it while the account is signed out", async () => {
  await atHome(async (_family, restart) => {
    await anEvening(1);
    await signOut();
    for (const when of ["at once", "after the next start"]) {
      if (when !== "at once") await restart();
      assert.equal(people.activeId, "one", when);
      assert.deepEqual(finds(1, people.activeId), nothing, when);
      assert.deepEqual([listLocalCw(), listLocalCw(true)], [[], []], when);
      assert.equal(getNuvioAccountId(), null, when);
      const options = { episodes: [], videos: [] } as never;
      const places = watchedProviderWrites(film("tt9"), true, options);
      assert.ok(!places.some(({ provider }) => provider === "Nuvio"), when);
    }
    assert.deepEqual(loadNuvioState().profiles, []);
  });
});

test("signing out takes the sign-in, the PINs and what the account can send again", async () => {
  await atHome(async (family) => {
    family.list(1, "tt7");
    await act(async () => {
      await toggleWatchlist(film("tt8"));
    });
    await later(5);
    const copies = {
      "harbor.nuvio.library.x.slot.1": "[]",
      "harbor.nuvio.library.cursor.x.slot.1": "7",
      "harbor.nuvio.watch_progress.x.slot.1": "[]",
      "harbor.nuvio.watched_items.x.slot.1": "[]",
      "harbor.nuvio.playback_items.v2.x.slot.1": "[]",
      "harbor.nuvio.addons.v1.x.slot.1": "[]",
      "harbor.nuvio.pin_cache.x.1": "a hash",
      "harbor.installed-addons.nuvio-1": '[{"transportUrl":"https://a.example/key/manifest.json"}]',
      "harbor.theme-session.nuvio": '{"token":"t","user":{"id":"one"}}',
    };
    for (const [name, value] of Object.entries(copies)) localStorage.setItem(name, value);
    await signOut();
    assert.deepEqual(
      names().filter((name) => name in copies),
      [],
    );
    assert.deepEqual(readCachedNuvioLibrary(1), []);
    assert.equal(loadNuvioState().session, null);
    assert.ok(!localStorage.getItem("harbor.nuvio.state.v1")!.includes("made-up"), "nor its key");
  });
});

test("somebody with another account finds nothing of who signed out", async () => {
  await atHome(async (family) => {
    await anEvening(1);
    await anEvening(2);
    await signOut();
    family.changeAccount("22222222-2222-4222-8222-222222222222");
    for (const place of [1, 2]) family.join(place, `Other ${place}`);
    await signIn();
    for (const place of [1, 2]) {
      await open(place);
      assert.deepEqual(finds(place), nothing, `at ${place}`);
      assert.equal(nuvioKidOf(place), null);
    }
    assert.deepEqual(
      names().filter((name) => name.includes("11111111-1111")),
      [],
    );
  });
});

test("a person who was removed elsewhere meanwhile leaves nothing to the next at that place", async () => {
  await atHome(async (family) => {
    await anEvening(2);
    await signOut();
    family.leave(2);
    await signIn();
    family.join(2, "Three");
    await signOut();
    await signIn();
    await open(2);
    assert.deepEqual(finds(2), nothing);
    assert.equal(nuvioKidOf(2), null);
  });
});
