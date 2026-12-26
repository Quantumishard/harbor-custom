import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { later } from "./helpers/window-keys.tsx";
import { act, renderElement } from "./helpers/picker-dom.tsx";

Object.assign(globalThis, { __APP_VERSION__: "0.0.0" });

const { runLibraryAction, remoteCommandFailure } = await import("@/lib/remote/library-commands");
const { MobileRemoteProvider, useMobileRemote } = await import("@/views/mobile/mobile-remote");
const { TrackGroup } = await import("@/views/mobile/mobile-detail/track-group");
const { SettingsProvider } = await import("@/lib/settings");
const { setSession: setSimkl } = await import("@/lib/simkl/session");
const { setSession: setAnilist } = await import("@/lib/anilist/session");
const { setSession: setMal } = await import("@/lib/mal/session");
const { idleSnapshot } = await import("@/lib/remote/protocol");
const { watchlistHas } = await import("@/lib/watchlist");

// The phone sends a command and the PC does it. When the PC cannot, or a service does not take it,
// the PC answers with an error, and the phone has to say so.

const before = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket };
/** The connection of the phone to the PC. */
class Line {
  static OPEN = 1;
  static last: Line;
  readyState = 1;
  sent: { t: string; command?: { action: string } }[] = [];
  onopen = () => {};
  onmessage = (_event: { data: string }) => {};
  constructor() {
    Line.last = this;
  }
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {}
}
const hear = (message: object) =>
  act(async () => Line.last.onmessage({ data: JSON.stringify(message) }));

let answers = (_url: URL, _init?: RequestInit): Response => Response.json([]);
beforeEach(() => {
  localStorage.clear();
  answers = () => Response.json([]);
  globalThis.fetch = (async (address: string | URL, init?: RequestInit) =>
    answers(new URL(String(address), "http://localhost"), init)) as typeof fetch;
  Object.assign(globalThis, { WebSocket: Line });
});
afterEach(() => {
  setSimkl(null);
  setMal(null);
  setAnilist(null);
  Object.assign(globalThis, before);
});

type Op = Parameters<typeof runLibraryAction>[0]["op"];
/** What the PC answers when it could not do all of it, null when it did. */
async function onThePc(metaId: string, op: Op) {
  let answer: ReturnType<typeof remoteCommandFailure> | null | undefined;
  const metaType = metaId.startsWith("mal:") ? "anime" : "movie";
  runLibraryAction({ action: "libraryAction", metaId, metaType, name: "Heat", op }).then(
    () => (answer = null),
    (error) => (answer = remoteCommandFailure(error)),
  );
  await later(10);
  assert.notEqual(answer, undefined, "it has ended");
  return answer!;
}
const simklIsThere = () => setSimkl({ accessToken: "made-up", username: "somebody" });
const malIsThere = () =>
  setMal({
    accessToken: "made-up",
    refreshToken: "made-up",
    expiresAt: Date.now() + 1e9,
    userName: "somebody",
  } as never);

test("a change of profile during verification stops a MyAnimeList deletion", async () => {
  malIsThere();
  const methods: string[] = [];
  answers = (_, init) => {
    methods.push(init?.method ?? "GET");
    localStorage.setItem("harbor.profiles.v1", JSON.stringify({ activeId: "other" }));
    return Response.json({
      id: 5,
      num_episodes: 3,
      my_list_status: { status: "watching", num_episodes_watched: 1 },
    });
  };
  const failure = await onThePc("mal:5", { kind: "mal", status: null });
  assert.deepEqual(methods, ["GET"]);
  assert.deepEqual(failure?.library?.left, ["MyAnimeList"]);
});

test("a new tracker account never receives a pending status change", async () => {
  const signIn = { accessToken: "one", createdAt: 1, expiresAt: Date.now() + 1e9 };
  setAnilist({ ...signIn, userId: 1, userName: "one" });
  simklIsThere();
  malIsThere();
  const requests: string[] = [];
  answers = (url, init) => {
    if (init?.method === "POST" || init?.method === "PATCH") requests.push(url.pathname);
    return Response.json({});
  };
  for (const [metaId, op] of [
    ["anilist:7", { kind: "anilist", status: "CURRENT" }],
    ["mal:5", { kind: "mal", status: "watching" }],
    ["tt0113277", { kind: "simkl", status: "completed" }],
  ] as const) {
    const work = runLibraryAction({ action: "libraryAction", metaId, metaType: "movie", op });
    if (op.kind === "anilist") setAnilist({ ...signIn, userId: 2, userName: "two" });
    if (op.kind === "mal") malIsThere();
    if (op.kind === "simkl") setSimkl({ accessToken: "two", username: "two" });
    await assert.rejects(work);
  }
  assert.deepEqual(requests, []);
});

test("the PC names the service that did not take a status or a removal", async () => {
  simklIsThere();
  malIsThere();
  answers = () => new Response("", { status: 400 });
  const simkl = await onThePc("tt0113277", { kind: "simkl", status: "completed" });
  assert.deepEqual(simkl?.library, { updated: [], left: ["Simkl"] });
  const mal = await onThePc("mal:5", { kind: "mal", status: "watching" });
  assert.deepEqual(mal?.library, { updated: [], left: ["MyAnimeList"] });
  answers = (_url, init) =>
    init?.method === "DELETE"
      ? new Response("", { status: 400 })
      : Response.json({
          id: 5,
          num_episodes: 3,
          my_list_status: { status: "watching", num_episodes_watched: 1 },
        });
  const removal = await onThePc("mal:5", { kind: "mal", status: null });
  assert.deepEqual(removal?.library, { updated: [], left: ["MyAnimeList"] });
  const unknown = await onThePc("tt0113277", { kind: "anilist", status: "CURRENT" });
  assert.deepEqual(unknown?.library, { updated: [], left: ["AniList"] });
});

test("taking off a list what is not on it is no failure", async () => {
  malIsThere();
  const asked: string[] = [];
  answers = (_url, init) => {
    asked.push(init?.method ?? "GET");
    return Response.json({ id: 6, num_episodes: 3 });
  };
  assert.equal(await onThePc("mal:6", { kind: "mal", status: null }), null);
  assert.equal(asked.includes("DELETE"), false);
});

test("a title for the watchlist is saved here, and the service that failed is named", async () => {
  assert.equal(await onThePc("tt0113277", { kind: "watchlist", on: true }), null);
  assert.equal(watchlistHas("tt0113277"), true);
  simklIsThere();
  answers = (url) =>
    url.host.includes("simkl") ? new Response("", { status: 400 }) : Response.json([]);
  const answer = await onThePc("tt0113278", { kind: "watchlist", on: true });
  assert.equal(watchlistHas("tt0113278"), true);
  assert.deepEqual(answer?.library, { updated: ["Harbor"], left: ["Simkl"] });
});

test("another command that fails says no more than that", () => {
  const failed = remoteCommandFailure(new Error("DLNA 0x80070490"));
  assert.equal(failed.t, "error");
  assert.equal("library" in failed, false);
});

async function phone(page: React.ReactNode) {
  const shown = await renderElement(
    <SettingsProvider>
      <MobileRemoteProvider>{page}</MobileRemoteProvider>
    </SettingsProvider>,
  );
  await hear({ t: "snapshot", snapshot: idleSnapshot() });
  return shown;
}
const alerts = () =>
  [...document.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent ?? "");

test("the phone says what was saved, and where it was not", async () => {
  await phone(null);
  assert.deepEqual(alerts(), []);
  const library = { updated: ["Trakt"], left: ["Simkl", "AniList"] };
  await hear({ t: "error", message: "for the log", library });
  assert.equal(alerts().length, 1);
  assert.match(alerts()[0], /Trakt[^]*Simkl, AniList/);
  assert.doesNotMatch(alerts()[0], /for the log/);
  await hear({ t: "error", message: "DLNA 0x80070490" });
  assert.equal(alerts().length, 1);
  assert.doesNotMatch(alerts()[0], /DLNA|Simkl/);
  assert.notEqual(alerts()[0], "");
});

test("the phone translates a refusal without library details", async () => {
  const { ensureUiLocale } = await import("@/lib/i18n/load-locale");
  const { getUiLanguage, setUiLanguage, t } = await import("@/lib/i18n");
  const original = getUiLanguage();
  await ensureUiLocale("ar");
  await phone(null);
  try {
    await act(async () => setUiLanguage("ar"));
    await hear({ t: "error", message: "for the log" });
    assert.deepEqual(alerts(), [t("Something went wrong.")]);
  } finally {
    await act(async () => setUiLanguage(original));
  }
});

test("a status that did not arrive is not shown as chosen", async () => {
  const Page = () => {
    const { sendCommand, refused } = useMobileRemote();
    return (
      <TrackGroup
        trackers={{ trakt: false, simkl: false, anilist: false, mal: true }}
        isAnime
        isSeriesLike
        reduced
        refused={refused}
        send={(op) => sendCommand({ action: "libraryAction", metaId: "mal:5", op } as never)}
      />
    );
  };
  await phone(<Page />);
  const press = (part: string) =>
    act(async () =>
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent!.includes(part))!
        .click(),
    );
  const marks = () => document.querySelectorAll("p").length;
  await press("MyAnimeList");
  const none = document.querySelector("button")!.textContent;
  await press("Completed");
  assert.equal(Line.last.sent.at(-1)?.command?.action, "libraryAction");
  assert.notEqual(document.querySelector("button")!.textContent, none);
  assert.equal(marks(), 1);
  await hear({ t: "error", message: "", library: { updated: [], left: ["MyAnimeList"] } });
  assert.equal(document.querySelector("button")!.textContent, none);
  assert.equal(marks(), 0);
});
