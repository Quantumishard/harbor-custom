import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function loader(get, current = () => true) {
  const api = {};
  const code = ts.transpileModule(
    readFileSync(
      new URL("../src/lib/social/profile-rating-engagement.ts", import.meta.url),
      "utf8",
    ),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  new Function("require", "exports", code)((id) => {
    if (id === "./client") return { socialGet: get };
    if (id === "@/lib/theme-auth") return { captureSessionScope: () => current };
    throw new Error(id);
  }, api);
  return api.loadProfileRatingEngagement;
}

test("rating engagement reads every author page in batches with the cancellation signal", async () => {
  const controller = new AbortController();
  const calls = [];
  const load = loader(async (path, signal) => {
    assert.equal(signal, controller.signal);
    calls.push(path);
    const later = path.includes("cursor=");
    return {
      items: [
        {
          contentType: later ? "series" : "movie",
          contentId: "same-id",
          reactions: { count: later ? 8 : 2 },
          comments: { count: later ? 1 : 9 },
        },
      ],
      nextCursor: later ? undefined : "next&one",
    };
  });
  const result = await load("a/b", controller.signal);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /a%2Fb\/reviews\?limit=50$/);
  assert.match(calls[1], /cursor=next%26one/);
  assert.deepEqual(result.get("movie:same-id"), { likes: 2, comments: 9 });
  assert.deepEqual(result.get("series:same-id"), { likes: 8, comments: 1 });
});

test("engagement loading rejects account changes, cancellation and repeated cursors", async () => {
  let current = true;
  const account = loader(
    async () => {
      current = false;
      return { items: [] };
    },
    () => current,
  );
  await assert.rejects(account("a", new AbortController().signal), /Account changed/);
  const controller = new AbortController();
  const cancelled = loader(async () => {
    controller.abort();
    return { items: [] };
  });
  await assert.rejects(cancelled("a", controller.signal), { name: "AbortError" });
  const repeated = loader(async () => ({ items: [], nextCursor: "same" }));
  await assert.rejects(repeated("a", new AbortController().signal), /Repeated ratings cursor/);
});
