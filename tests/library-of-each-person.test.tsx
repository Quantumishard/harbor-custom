import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { ReactNode } from "react";
import "./_indexeddb-stub.ts";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { later, settle } from "./helpers/window-keys.tsx";

const { useTitleMediaServers } = await import("@/hooks/use-title-media-servers");
const { restoreLocalLibrary } = await import("@/lib/local-library");
const { putMediaServerItems } = await import("@/lib/media-server/index-store");
const { useProfiles } = await import("@/lib/profiles");
const { RemoteHostMount } = await import("@/lib/remote/host-mount");
const { buildRemoteSnapshot } = await import("@/lib/remote/session");
const { useBpLibraryFeed } = await import("@/views/big-picture/use-bp-library");
const { LocalTab } = await import("@/views/library/local-tab");
const { MediaServersTab } = await import("@/views/library/media-servers-tab");
const { HomeServersTab } =
  await import("@/views/settings/streaming-sources-panel/home-servers-tab");

type Person = "anna" | "ben";
let households = 0;

/** Anna and Ben each have a home server with one film on it. Anna is there and has `page` open. */
async function household(t: TestContext, page: ReactNode) {
  households += 1;
  const ids = { anna: `m-anna-${households}`, ben: `m-ben-${households}` };
  const server = (name: Person) => ({
    id: `server-${name}-${households}`,
    profileId: ids[name],
    provider: "jellyfin",
    name: `The server of ${name}`,
    origin: "http://127.0.0.1:9",
    userId: name,
    enabled: true,
    refreshInterval: "manual",
  });
  const film = (name: Person, place: number) => ({
    id: `film-${name}-${households}`,
    connectionId: server(name).id,
    libraryId: "films",
    kind: "movie",
    title: `A film of ${name}`,
    identity: { imdbId: `tt83${households}0${place}` },
    versions: [],
    updatedAt: 1,
  });
  let profiles!: ReturnType<typeof useProfiles>;
  function House() {
    profiles = useProfiles();
    return wholePage(page);
  }
  globalThis.fetch = (async () => new Response("", { status: 503 })) as typeof fetch;
  await putMediaServerItems([film("anna", 1), film("ben", 2)] as never);
  const view = await openHarbor(<House />, () => {
    const family = (["anna", "ben"] as const).map((name) => ({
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
    const settings = JSON.stringify({ profilePromptInterval: "never", remoteControlEnabled: true });
    localStorage.setItem(
      "harbor.profiles.v1",
      JSON.stringify({ profiles: family, activeId: ids.anna }),
    );
    localStorage.setItem("harbor.settings", settings);
    localStorage.setItem("harbor.settings.shared", settings);
    localStorage.setItem(
      "harbor.media-server.connections.v1",
      JSON.stringify([server("anna"), server("ben")]),
    );
    for (const section of ["local", "media-servers"]) {
      const of = (name: Person, sort: string) =>
        localStorage.setItem(
          `harbor.library.filters.${section}.${ids[name]}`,
          JSON.stringify({ type: "all", genres: [], sort, sortDir: "desc" }),
        );
      of("anna", "title");
      of("ben", "year");
    }
  });
  t.after(view.unmount);
  await settle(600);
  return {
    ids,
    opens: async (name: Person) => {
      await act(() => void profiles.selectProfile(ids[name]));
      await settle(600);
    },
    /** What is asked from now on is answered once the test calls what this gives back. */
    holdsAnswers: () => {
      const { fetch } = globalThis;
      let answer!: () => void;
      const held = new Promise<void>((done) => (answer = done));
      globalThis.fetch = ((...asked) => held.then(() => fetch(...asked))) as typeof fetch;
      return answer;
    },
    /** By what somebody has a tab of the library sorted. */
    sorts: (section: string, name: Person) =>
      Object.values(
        JSON.parse(localStorage.getItem(`harbor.library.filters.${section}.${ids[name]}`)!),
      ).slice(2, 4),
    shows: (text: string) => document.body.textContent!.includes(text),
  };
}

for (const [section, Tab] of [
  ["local", LocalTab],
  ["media-servers", MediaServersTab],
] as const)
  test(`everybody keeps their own order in the library: ${section}`, async (t) => {
    const file = {
      path: "D:/a.mkv",
      filename: "a.mkv",
      type: "movie",
      title: "A file",
      source: "file",
      addedAt: 1,
    };
    restoreLocalLibrary(JSON.stringify([{ ...file, id: "a file", size: 1, mtime: 1 }]));
    const house = await household(t, <Tab />);
    await house.opens("ben");
    // The other way round, please.
    const order = document.querySelector(".lucide-arrow-down-up")!.closest("div")!.parentElement!;
    await act(() => order.querySelector<HTMLButtonElement>(":scope > button")!.click());
    assert.deepEqual(house.sorts(section, "anna"), ["title", "desc"]);
    assert.deepEqual(house.sorts(section, "ben"), ["year", "asc"]);
  });

for (const [where, page] of [
  ["in the settings", <HomeServersTab />],
  ["in the library", <MediaServersTab />],
] as const)
  test(`everybody sees their own home servers ${where}`, async (t) => {
    const house = await household(t, page);
    const what = where === "in the settings" ? "The server of" : "A film of";
    assert.deepEqual([house.shows(`${what} anna`), house.shows(`${what} ben`)], [true, false]);
    await house.opens("ben");
    assert.deepEqual([house.shows(`${what} anna`), house.shows(`${what} ben`)], [false, true]);
  });

test("Big Picture shows the films on the home server of whoever is there", async (t) => {
  let films: string[] = [];
  const Row = () => {
    films = useBpLibraryFeed("media-servers").entries.map(({ meta }) => meta.name);
    return null;
  };
  const house = await household(t, <Row />);
  assert.deepEqual(films, ["A film of anna"]);
  await house.opens("ben");
  assert.deepEqual(films, ["A film of ben"]);
});

test("the page of a title names only the home servers of who is there", async (t) => {
  let servers: string[] = [];
  const film = `tt83${households + 1}01`;
  const Title = () => {
    servers = useTitleMediaServers(film).map(({ name }) => name);
    return null;
  };
  const house = await household(t, <Title />);
  assert.deepEqual(servers, ["The server of anna"]);
  await house.opens("ben");
  assert.deepEqual(servers, []);
});

test("the phone lists the films on the home server of who is there", async (t) => {
  const house = await household(t, <RemoteHostMount />);
  const sent = () => buildRemoteSnapshot().library!.mediaServers!.map(({ name }) => name);
  await later(1);
  assert.deepEqual(sent(), ["A film of anna"]);
  const answer = house.holdsAnswers();
  await house.opens("ben");
  assert.deepEqual(sent(), [], "before his own are read");
  answer();
  await settle(600);
  assert.deepEqual(sent(), ["A film of ben"]);
});
