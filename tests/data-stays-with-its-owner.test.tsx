import assert from "node:assert/strict";
import test, { beforeEach, type TestContext } from "node:test";
import { useRef } from "react";
import { act } from "./helpers/picker-dom.tsx";
import { inNuvio, signedIn, url } from "./helpers/addon-accounts";

const { createRoot } = await import("react-dom/client");
const { deleteAddonFromNuvio } = await import("@/lib/nuvio/nuvio-sync");
const { listMangaProgress } = await import("@/lib/manga-progress");
const { useReaderProgress } = await import("@/views/manga/manga-reader/hooks/use-reader-progress");
const { holdsUnsentRatings, readRatings } = await import("@/lib/ratings/store");
const { reloadSession } = await import("@/lib/theme-auth");
const { activeProfileId } = await import("@/lib/active-profile-id");

beforeEach(() => localStorage.clear());

test("an add-on that Nuvio never had is not named to it", async () => {
  const account = inNuvio(["a"], ["a"]);
  const told: string[] = [];
  const answers = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    told.push(`${init?.method ?? "GET"} ${decodeURIComponent(String(input))} ${init?.body ?? ""}`);
    return answers(input, init);
  }) as typeof fetch;
  assert.equal(await deleteAddonFromNuvio(1, url("only-stremio-has-it")), true);
  assert.deepEqual(
    told.filter((request) => request.includes("only-stremio-has-it")),
    [],
  );
  assert.equal(await deleteAddonFromNuvio(1, url("a")), true);
  assert.deepEqual(account.ids(), []);
});

for (const service of ["trakt", "simkl"] as const) {
  test(`${service}: what waits without a name does not go to the next sign-in without one`, async (t: TestContext) => {
    signedIn();
    const waiting = await import(`@/lib/${service}/pending-sync`);
    const session = await import(`@/lib/${service}/session`);
    const { completeAuthorization } = await import(`@/lib/${service}/device-auth`);
    const list = service === "trakt" ? waiting.listPendingStops : waiting.listPendingWatches;
    const wait = (id: string) =>
      service === "trakt"
        ? waiting.recordPendingStop(id, undefined, 100)
        : waiting.recordPendingWatch(id, undefined, id);
    t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 404 }));
    const signsIn = () =>
      completeAuthorization({
        accessToken: "made-up",
        refreshToken: "made-up",
        createdAt: Math.floor(Date.now() / 1000),
        expiresIn: 3600,
        username: null,
      });
    await signsIn();
    wait("tt1");
    assert.deepEqual(
      list().map((p: { metaId: string }) => p.metaId),
      ["tt1"],
    );
    session.setSession(null);
    await signsIn();
    assert.deepEqual(list(), []);

    session.setSession({ ...session.getSession(), username: "somebody" });
    wait("tt2");
    session.setSession(null);
    await signsIn();
    assert.deepEqual(
      list().map((p: { metaId: string }) => p.metaId),
      ["tt2"],
      "one with a name waits for that person",
    );
    session.setSession(null);
  });
}

test("a manga chapter that is still loading is nobody else's reading", async (t) => {
  type Reading = { pid: string; loading: boolean; page: number; position?: { page: number } };
  let state: Reading = { pid: "anna", loading: true, page: 0 };
  function Reader({ pid, loading, page, position }: Reading) {
    useReaderProgress({
      pid,
      manga: { id: "m", title: "A manga" },
      chapter: { id: "one", chapter: "1" } as never,
      label: "1",
      total: loading ? 0 : 20,
      currentPage: page,
      index: 0,
      loading,
      failed: false,
      paged: true,
      book: false,
      readingPosition: position as never,
      resumeReady: !loading,
      settled: useRef(true),
      scrollRef: useRef(null),
    });
    return null;
  }
  const root = createRoot(document.getElementById("root")!);
  await act(() => root.render(<Reader {...state} />));
  t.after(() => act(() => root.unmount()));
  const turnTo = async (next: Partial<Reading>) => {
    state = { ...state, ...next };
    await act(() => root.render(<Reader {...state} />));
    await act(() => new Promise((done) => setTimeout(done, 750)));
  };
  const page = (person: string) => listMangaProgress(person)[0]?.page;
  await turnTo({ pid: "ben" });
  await turnTo({ loading: false, page: 11 });
  assert.deepEqual([page("anna"), page("ben")], [undefined, undefined]);
  await turnTo({ page: 12 });
  assert.deepEqual([page("anna"), page("ben")], [undefined, 13]);

  await turnTo({ position: { page: 12 } });
  await turnTo({ pid: "carl" });
  await turnTo({ position: undefined });
  assert.equal(page("carl"), undefined, "another way of reading turns no page");
});

test("a restored manga spread after a switch is not a turn or a completion", async (t) => {
  let report!: ReturnType<typeof useReaderProgress>;
  let finished = 0;
  function Book({ pid, loading }: { pid: string; loading: boolean }) {
    report = useReaderProgress({
      pid,
      manga: { id: "m", title: "A manga" },
      chapter: { id: "one", chapter: "1" } as never,
      label: "1",
      total: loading ? 0 : 12,
      currentPage: loading ? 0 : 11,
      index: 0,
      loading,
      failed: false,
      paged: true,
      book: true,
      resumeReady: !loading,
      settled: useRef(true),
      scrollRef: useRef(null),
      onCompleted: () => finished++,
    });
    return null;
  }
  const root = createRoot(document.getElementById("root")!);
  t.after(() => act(() => root.unmount()));
  await act(() => root.render(<Book pid="anna" loading />));
  await act(() => root.render(<Book pid="ben" loading />));
  await act(() => root.render(<Book pid="ben" loading={false} />));
  report(10, 12);
  assert.equal(finished, 0);
  assert.deepEqual(listMangaProgress("ben"), []);
  report(8, 10);
  assert.equal(listMangaProgress("ben")[0]?.page, 9);
  report(10, 12);
  assert.equal(finished, 1);
});

test("ratings of a profile's own list are found, whoever else is here", () => {
  const rating = { itemKey: "tt1", mediaType: "movie", score: 8, title: "A film", updatedAt: 1 };
  const profile = (id: string, more = {}) => ({ id, name: id, isPrimary: id === "one", ...more });
  const signIn = (id: string) =>
    localStorage.setItem(
      `harbor.theme-session.${id}`,
      JSON.stringify({ token: "made-up", user: { id: `${id}-account`, username: id } }),
    );
  localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({
      activeId: "two",
      profiles: [profile("one"), profile("two", { settingsLinked: false })],
    }),
  );
  signIn("one");
  signIn("two");
  localStorage.setItem("harbor.ratings.v1", JSON.stringify({ tt9: { ...rating, itemKey: "tt9" } }));
  reloadSession(true);
  assert.equal(activeProfileId(), "two");
  assert.deepEqual(readRatings(), [], "nobody knows whose the common ones are");
  localStorage.setItem("harbor.ratings.two", JSON.stringify({ tt1: rating }));
  assert.deepEqual(
    readRatings().map((r) => r.itemKey),
    ["tt1"],
  );
});

test("ratings that a Harbor account has not got yet outlast a change of the Nuvio account", () => {
  const list = (unsent?: boolean) =>
    JSON.stringify({ tt1: { itemKey: "tt1", score: 8, updatedAt: 1, unsent } });
  localStorage.setItem("harbor.ratings.of.nuvio.one", list(true));
  localStorage.setItem("harbor.ratings.of.nuvio.two", list());
  localStorage.setItem("harbor.watchlist.v1.nuvio-1", list(true));
  assert.equal(holdsUnsentRatings("harbor.ratings.of.nuvio.one"), true);
  assert.equal(holdsUnsentRatings("harbor.ratings.of.nuvio.two"), false);
  assert.equal(holdsUnsentRatings("harbor.watchlist.v1.nuvio-1"), false);
});
