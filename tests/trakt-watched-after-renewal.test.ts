import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule } from "./helpers/module-dom.ts";

const FILM = { id: 1, type: "movie", movie: { title: "Heat", year: 1995, ids: { imdb: "tt1" } } };

/** Trakt with Harbor's own client and sign-in; only the network and the disk are stand-ins. */
function trakt(username: string | null) {
  const disk = new Map<string, string>();
  const config = {
    TRAKT_API_BASE: "https://api.trakt.test",
    TRAKT_TOKEN_PROXY: "https://proxy.test/token",
    REFRESH_THRESHOLD_SEC: 0,
  };
  const session = evaluateModule("src/lib/trakt/session.ts", {
    "@/lib/active-profile-id": { activeProfileIsPrimary: () => false },
    "@/lib/secret-store": {
      readSharedSecret: (key: string) => disk.get(key) ?? null,
      writeSharedSecret: (key: string, value: string) => disk.set(key, value),
      subscribeSecretsReady: () => {},
    },
    "./config": config,
  });
  const signIn = (accessToken: string, name: string | null) =>
    session.setSession({
      accessToken,
      refreshToken: "refresh",
      createdAt: 1,
      expiresIn: 1,
      username: name,
    });
  signIn("old", username);
  let remembered = 0;
  const history = evaluateModule("src/lib/trakt/history.ts", {
    "@/lib/active-profile-id": { activeProfileId: () => "first" },
    "./session": session,
    "./client": evaluateModule("src/lib/trakt/client.ts", {
      "./config": config,
      "./session": session,
    }),
    "./watched-keys": { rememberTraktWatched: () => (remembered += 1) },
  });
  return {
    signIn,
    watched: () => history.fetchWatchedKeySet() as Promise<Set<string>>,
    remembered: () => remembered,
  };
}

/** Runs with a network that takes the token "new" only and gives it out for a refresh. */
async function online(run: () => Promise<void>, onHistory = () => {}) {
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://proxy.test"))
      return Response.json({
        access_token: "new",
        refresh_token: "r2",
        created_at: 2,
        expires_in: 1,
      });
    const { Authorization } = init!.headers as Record<string, string>;
    if (Authorization === "Bearer old") return new Response("", { status: 401 });
    onHistory();
    return Response.json([FILM]);
  };
  try {
    await run();
  } finally {
    globalThis.fetch = before;
  }
}

test("a sign-in that is renewed on the way does not throw the answer away", async () => {
  const { watched, remembered } = trakt("anna");
  await online(async () => {
    assert.deepEqual([...(await watched())], ["imdb:tt1"]);
    assert.equal(remembered(), 1);
  });
});

test("the answer for an account is not taken for the next one's", async () => {
  const { watched, remembered, signIn } = trakt("anna");
  await online(
    () => assert.rejects(watched),
    () => signIn("other", "ben"),
  );
  assert.equal(remembered(), 0);
});

test("a sign-in without a name is only itself", async () => {
  const { watched, signIn } = trakt(null);
  await online(
    () => assert.rejects(watched),
    () => signIn("other", null),
  );
});
