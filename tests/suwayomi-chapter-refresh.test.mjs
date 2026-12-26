import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function load(file, dependencies) {
  const compiled = ts.transpileModule(
    readFileSync(new URL(`../src/lib/manga/sources/suwayomi/${file}.ts`, import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", "window", "document", compiled)(
    (id) => {
      assert.ok(id in dependencies, `Unexpected dependency ${id}`);
      return dependencies[id];
    },
    module,
    module.exports,
    { setTimeout, clearTimeout, addEventListener() {} },
    { addEventListener() {} },
  );
  return module.exports;
}

const model = { isDigits: (id) => /^\d+$/.test(id), toDateIso: () => undefined };
const { gqlChapters, gqlChapterIdForIndex } = load("graphql", {
  "./model": model,
  "./server-message": {},
});
const { restChapters } = load("rest", { "./model": model });

test("GraphQL refresh discovers chapters even when the server already has chapters", async () => {
  const calls = [];
  const client = {
    postJson: async (_path, { query }) => {
      calls.push(query);
      return query.includes("mutation")
        ? {
            data: {
              fetchChapters: {
                chapters: [
                  { id: 1, sourceOrder: 1 },
                  { id: 2, sourceOrder: 2 },
                ],
              },
            },
          }
        : { data: { chapters: { nodes: [{ id: 1, sourceOrder: 1 }] } } };
    },
  };
  assert.equal((await gqlChapters(client, "42")).length, 1);
  assert.equal(calls.length, 1);
  assert.equal((await gqlChapters(client, "42", true)).length, 2);
  assert.match(calls[2], /fetchChapters/);
});

test("GraphQL refresh keeps stored chapters when the source is unavailable", async () => {
  for (const throws of [true, false]) {
    const client = {
      postJson: async (_path, { query }) => {
        if (!query.includes("mutation"))
          return { data: { chapters: { nodes: [{ id: 1, sourceOrder: 1 }] } } };
        if (throws) throw new Error("Source offline");
        return { errors: [{ message: "Source offline" }] };
      },
    };
    assert.equal((await gqlChapters(client, "42", true)).length, 1);
  }
});

test("REST refresh requests onlineFetch and falls back to stored chapters on failure", async () => {
  for (const failure of [false, true]) {
    const calls = [];
    const client = {
      getJson: async (path) => {
        calls.push(path);
        if (path.includes("?")) {
          if (failure) throw new Error("Source offline");
          return [{ index: 0 }, { index: 1 }];
        }
        return [{ index: 0 }];
      },
    };
    assert.equal((await restChapters(client, "42", true)).length, failure ? 1 : 2);
    assert.equal(calls[0], "/api/v1/manga/42/chapters?onlineFetch=true");
    assert.equal(calls.length, failure ? 2 : 1);
  }
});

test("GraphQL chapter keys match REST source-order indexes, not database IDs", async () => {
  const client = {
    postJson: async () => ({
      data: { chapters: { nodes: [{ id: 11370, sourceOrder: 61, chapterNumber: 58 }] } },
    }),
    getJson: async () => [{ id: 11370, index: 61, chapterNumber: 58 }],
  };
  const rest = await restChapters(client, "11354");
  const graph = await gqlChapters(client, "11354");
  assert.equal(rest[0].key, "61");
  assert.equal(graph[0].key, rest[0].key);
});

test("fallback resolves the exact manga and index, and rejects mismatched chapters", async () => {
  const client = {
    postJson: async (_path, { query }) => {
      assert.match(query, /mangaId: 11354, sourceOrder: 61/);
      return { data: { chapters: { nodes: [{ id: 11370, mangaId: 11354, sourceOrder: 61 }] } } };
    },
  };
  assert.equal(await gqlChapterIdForIndex(client, "11354", "61"), "11370");
  client.postJson = async () => ({
    data: { chapters: { nodes: [{ id: 61, mangaId: 1, sourceOrder: 67 }] } },
  });
  await assert.rejects(gqlChapterIdForIndex(client, "11354", "61"), /chapter_identity/);
});

test("reading progress never uses a REST index as a GraphQL chapter ID", async () => {
  const requests = [];
  const server = { base: "http://127.0.0.1:4567" };
  const client = {
    postJson: async () => ({
      data: { chapters: { nodes: [{ id: 11370, mangaId: 11354, sourceOrder: 61 }] } },
    }),
  };
  const { pushChapterProgress } = load("sync", {
    "@/lib/safe-fetch": {
      safeFetch: async (url, init) => {
        requests.push({ url, init });
        return new Response(
          JSON.stringify({ data: { updateChapter: { chapter: { id: 11370 } } } }),
        );
      },
    },
    "./model": {
      ...model,
      decodeChapterId: () => ({ mangaId: "11354", key: "61" }),
      makeServer: () => server,
      makeClient: () => client,
    },
    "./graphql": { gqlChapterIdForIndex },
  });
  assert.equal(await pushChapterProgress(server.base, "source~11354~61", 4, 44), true);
  assert.equal(requests.length, 1);
  assert.equal(JSON.parse(requests[0].init.body).variables.id, 11370);

  requests.length = 0;
  client.postJson = async () => ({ data: { chapters: { nodes: [] } } });
  assert.equal(await pushChapterProgress(server.base, "source~11354~61", 4, 44), true);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /manga\/11354\/chapter\/61$/);
  assert.equal(requests[0].init.method, "PATCH");
});

test("same extension and chapter indexes on different servers do not overwrite progress", () => {
  const sent = [];
  const registered = new Map();
  const { registerSuwayomiSourceBase, suwayomiBaseForSource, soleSuwayomiBase } = load(
    "auth-registry",
    {},
  );
  const { setSuwayomiBaseResolver, queueSuwayomiProgress, flushSuwayomiProgress } = load(
    "progress-bridge",
    {
      "./sync": {
        pushChapterProgress: async (...args) => {
          sent.push(args);
        },
      },
      "./model": { decodeChapterId: () => ({ sourceId: "same", mangaId: "11354", key: "61" }) },
      "./auth-registry": { soleSuwayomiBase, suwayomiBaseForSource },
    },
  );
  registerSuwayomiSourceBase("same", "http://one.test");
  registerSuwayomiSourceBase("same", "http://two.test");
  assert.equal(suwayomiBaseForSource("same"), undefined);
  registered.set("server-one", "http://one.test");
  registered.set("server-two", "http://two.test");
  setSuwayomiBaseResolver((id) => registered.get(id) ?? null);
  queueSuwayomiProgress({ chapterId: "server-one::same~11354~61", page: 4, totalPages: 44 });
  queueSuwayomiProgress({ chapterId: "server-two::same~11354~61", page: 9, totalPages: 44 });
  queueSuwayomiProgress({ chapterId: "removed-server::same~11354~61", page: 15, totalPages: 44 });
  flushSuwayomiProgress();
  assert.deepEqual(
    sent.map((x) => [x[0], x[2]]),
    [
      ["http://one.test", 4],
      ["http://two.test", 9],
    ],
  );
});
