// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { AnilistApiError, isAnilistNotFound } from "../src/lib/anilist/errors.ts";
import { anilistLoadRetry } from "../src/lib/anilist/load-retry.ts";

test("a rate limit is retried just after the wait AniList asked for", () => {
  assert.deepEqual(anilistLoadRetry(new AnilistApiError(429, "", 40_000), 0), {
    delayMs: 41_000,
    rateLimited: true,
  });
});

test("any other failure is retried after fifteen seconds", () => {
  for (const error of [
    new Error("network"),
    new AnilistApiError(500, ""),
    new AnilistApiError(429, ""),
    null,
    "timeout",
  ]) {
    assert.deepEqual(anilistLoadRetry(error, 0), { delayMs: 15_000, rateLimited: false });
  }
});

test("after two automatic retries the next one is left to the user", () => {
  assert.equal(anilistLoadRetry(new Error("network"), 2), null);
  assert.equal(anilistLoadRetry(new AnilistApiError(429, "", 40_000), 2), null);
  assert.notEqual(anilistLoadRetry(new Error("network"), 1), null);
});

const NOT_FOUND_BODY = JSON.stringify({
  errors: [{ message: "Not Found.", status: 404, locations: [{ line: 1, column: 20 }] }],
  data: { Media: null },
});

test("AniList not having the anime is told apart from a failed request", () => {
  assert.equal(isAnilistNotFound(new AnilistApiError(404, NOT_FOUND_BODY)), true);
  // A GraphQL error on a 200 reaches callers reduced to its message.
  assert.equal(isAnilistNotFound(new AnilistApiError(200, "Not Found.")), true);
  for (const error of [
    new AnilistApiError(404, "<html><body>404 Not Found</body></html>"),
    new AnilistApiError(404, "{}"),
    new AnilistApiError(200, "Not Found.; Invalid token"),
    new AnilistApiError(200, "Missing GraphQL data"),
    new AnilistApiError(500, NOT_FOUND_BODY),
    new AnilistApiError(429, "", 40_000),
    new Error("Not Found."),
    null,
  ]) {
    assert.equal(isAnilistNotFound(error), false);
  }
});
