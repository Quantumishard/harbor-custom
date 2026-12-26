import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

function setup(response: unknown, failOnce = false) {
  let profile = "a";
  let session = { username: "a" };
  let requests = 0;
  let advance: (() => void) | undefined;
  const code = ts.transpileModule(readFileSync("src/lib/trakt/scrobble.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports: any = {};
  const mocks: Record<string, any> = {
    "@/lib/active-profile-id": { activeProfileId: () => profile },
    "./session": { getSession: () => session },
    "./client": {
      TraktApiError: class extends Error {},
      traktRequest: async (_path: string, opts: any) => {
        opts.assertCurrent?.();
        requests++;
        if (failOnce && requests === 1) throw Error("offline");
        return response;
      },
    },
  };
  new Function("require", "exports", "setTimeout", code)(
    (id: string) => {
      assert.ok(id in mocks, id);
      return mocks[id];
    },
    exports,
    (fn: () => void) => {
      advance = fn;
    },
  );
  return {
    api: exports,
    requests: () => requests,
    changeAccount: () => {
      profile = "b";
      session = { username: "b" };
    },
    advance: () => {
      assert.ok(advance);
      advance();
    },
  };
}
const movie = { kind: "movie", ids: { imdb: "tt1234567" } };

test("a successful HTTP pause response is not a confirmed watched stop", async () => {
  const h = setup({ action: "pause", progress: 75 });
  assert.equal(await h.api.scrobbleStop(movie, 75), "failed");
});

test("a stop retry cannot send the old movie on a different profile", async () => {
  const h = setup({ action: "scrobble", progress: 100 }, true);
  const result = h.api.scrobbleStop(movie, 100);
  await Promise.resolve();
  h.changeAccount();
  h.advance();
  assert.equal(await result, "failed");
  assert.equal(h.requests(), 1);
});

test("confirmed scrobble acknowledgement records the movie", async () => {
  const h = setup({ action: "scrobble", progress: 100 });
  assert.equal(await h.api.scrobbleStop(movie, 100), "recorded");
  assert.equal(h.requests(), 1);
});

test("movie history retry is guarded before the next account's request", async () => {
  let profile = "a",
    session = { username: "a" };
  let requests = 0;
  const code = ts.transpileModule(readFileSync("src/lib/trakt/history.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const api: any = {};
  const mocks: Record<string, any> = {
    "@/lib/active-profile-id": { activeProfileId: () => profile },
    "./session": { getSession: () => session },
    "./watched-keys": {},
    "./client": {
      traktRequest: async (_path: string, opts: any) => {
        opts.assertCurrent?.();
        requests++;
        profile = "b";
        session = { username: "b" };
        opts.assertCurrent?.();
        requests++;
        return { added: { movies: 1 } };
      },
    },
  };
  new Function("require", "exports", code)((id: string) => {
    assert.ok(id in mocks, id);
    return mocks[id];
  }, api);
  assert.equal(await api.pushWatched(movie), false);
  assert.equal(requests, 1);
});
