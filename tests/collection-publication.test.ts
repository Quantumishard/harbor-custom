// @ts-expect-error Node test types are outside browser config.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are outside browser config.
import { beforeEach, test } from "node:test";
// @ts-expect-error Node test types are outside browser config.
import { registerHooks } from "node:module";
// @ts-expect-error Node test types are outside browser config.
import { readFileSync } from "node:fs";
const endpoint = new URL("../src/lib/config/endpoints.ts", import.meta.url).href;
const themeAuth = new URL("../src/lib/theme-auth.ts", import.meta.url).href;
const hook = registerHooks({
  load(url, context, nextLoad) {
    if (url === themeAuth)
      return {
        format: "module",
        shortCircuit: true,
        source:
          "export const authToken = () => globalThis.fixtureToken; export const currentAuthor = () => ({handle: 'fixture-owner'});",
      };
    return url === endpoint
      ? {
          format: "module-typescript",
          shortCircuit: true,
          source: `import.meta.env = {};\n${readFileSync(new URL(url), "utf8")}`,
        }
      : nextLoad(url, context);
  },
});
const publication = await import("../src/lib/collection-publication.ts").catch((error) => {
  if (error.code === "ERR_MODULE_NOT_FOUND") return {};
  throw error;
});
const sync = await import("../src/lib/social/collections-sync.ts");
const collections = await import("../src/lib/collections.ts");
hook.deregister();
let values: Map<string, string>;
let failStorage = false;
let failNetwork = false;
let beforeReply = () => {};
let requests = 0;
const key = "harbor.collections.a";
const profile = { activeId: "a", settingsLinked: false };
const mirrorResponse = () =>
  new Response(
    JSON.stringify({
      isOwner: true,
      handle: "fixture-owner",
      collections: JSON.parse(values.get(key) ?? "[]"),
    }),
  );
beforeEach(() => {
  globalThis.fixtureToken = "fixture";
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      location: { hostname: "fixture.invalid", origin: "https://fixture.invalid" },
      dispatchEvent: () => true,
    },
  });
  values = new Map([
    [
      "harbor.profiles.v1",
      JSON.stringify({ activeId: "a", profiles: [{ id: "a", settingsLinked: false }] }),
    ],
    [
      key,
      JSON.stringify([
        {
          id: "c",
          name: "Collection",
          items: [{ id: "tt1", custom: true }],
          custom: { keep: true },
        },
      ]),
    ],
  ]);
  failStorage = false;
  failNetwork = false;
  requests = 0;
  beforeReply = () => {};
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (failStorage) throw new Error("full");
        values.set(key, value);
      },
    },
  });
  globalThis.fetch = async (_url, init) => {
    if (init?.method !== "PATCH") return mirrorResponse();
    requests++;
    assert.equal(
      JSON.parse(values.get(key)!)[0].shared,
      undefined,
      "No optimistic publication state",
    );
    const body = JSON.parse(String(init?.body));
    assert.equal(body.collections[0]?.custom, undefined, "Private local metadata is not published");
    assert.equal(body.collections[0]?.items[0]?.custom, undefined);
    beforeReply();
    if (failNetwork) return new Response("failure", { status: 500 });
    return new Response(String(init?.body));
  };
});
const publish = () => {
  assert.equal(typeof publication.setCollectionPublication, "function");
  return publication.setCollectionPublication({
    collectionId: "c",
    shared: true,
    profile,
    token: "fixture",
  });
};
test("publication commits local state only after remote acknowledgement and preserves metadata", async () => {
  await publish();
  assert.equal(requests, 1);
  const saved = JSON.parse(values.get(key)!)[0];
  assert.equal(saved.shared, true);
  assert.deepEqual(saved.custom, { keep: true });
  assert.equal(saved.items[0].custom, true);
});
test("failed publication leaves local shared state unchanged", async () => {
  const before = values.get(key);
  failNetwork = true;
  await assert.rejects(publish(), /publish/i);
  assert.equal(values.get(key), before);
});
test("acknowledged publication with failed local storage reports the partial outcome", async () => {
  const before = values.get(key);
  failStorage = true;
  await assert.rejects(publish(), /server.*accepted.*local/i);
  assert.equal(values.get(key), before);
});
test("publication refuses saved copies, switched accounts, and concurrent local edits", async () => {
  values.set(
    key,
    JSON.stringify([
      { id: "c", name: "Copy", sourceHandle: "other", sourceId: "origin", items: [] },
    ]),
  );
  await assert.rejects(publish(), /original|saved/i);
  assert.equal(requests, 0);
  values.set(key, JSON.stringify([{ id: "c", name: "Collection", items: [] }]));
  globalThis.fixtureToken = "other";
  await assert.rejects(publish(), /account|profile/i);
  assert.equal(requests, 0);
  globalThis.fixtureToken = "fixture";
  beforeReply = () => values.set(key, JSON.stringify([{ id: "c", name: "New name", items: [] }]));
  await assert.rejects(publish(), /server.*accepted.*local/i);
  assert.equal(JSON.parse(values.get(key)!)[0].name, "New name");
});

test("deleting a shared collection acknowledges unpublication before local deletion", async () => {
  values.set(key, JSON.stringify([{ id: "c", name: "Published", shared: true, items: [] }]));
  globalThis.fetch = async (_url, init) => {
    if (init?.method !== "PATCH") return mirrorResponse();
    requests++;
    assert.equal(JSON.parse(values.get(key)!)[0].shared, true);
    assert.deepEqual(JSON.parse(String(init?.body)), { collections: [], clearCollections: true });
    return new Response(JSON.stringify({ collections: [] }));
  };
  assert.equal(typeof publication.deleteCollectionAcknowledged, "function");
  failStorage = true;
  await assert.rejects(
    publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: "fixture" }),
    /unpublished.*local/i,
  );
  assert.equal(JSON.parse(values.get(key)!).length, 1);
  failStorage = false;
  await publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: "fixture" });
  assert.equal(values.get(key), "[]");
  assert.equal(requests, 2);
});

test("deleting a saved copy preserves its original publication without a network request", async () => {
  values.set(
    key,
    JSON.stringify([
      {
        id: "c",
        name: "Saved",
        sourceHandle: "original",
        sourceId: "original-id",
        shared: true,
        items: [],
      },
    ]),
  );
  await publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: null });
  assert.equal(values.get(key), "[]");
  assert.equal(requests, 0);
});

test("overlapping publish and delete read fresh state after the account queue lock", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const bodies: Array<{ collections: Array<{ id: string; shared?: boolean }> }> = [];
  globalThis.fetch = async (_url, init) => {
    if (init?.method !== "PATCH") return mirrorResponse();
    const body = JSON.parse(String(init?.body));
    bodies.push(body);
    if (bodies.length === 1) await gate;
    return new Response(JSON.stringify(body));
  };
  const first = publish();
  await new Promise((resolve) => setImmediate(resolve));
  const second = publication.deleteCollectionAcknowledged({
    collectionId: "c",
    profile,
    token: "fixture",
  });
  const completed = Promise.allSettled([first, second]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(bodies.length, 1, "No overlapping full-array publication");
  release();
  const result = await completed;
  assert.ok(
    result.every((item) => item.status === "fulfilled"),
    JSON.stringify(result),
  );
  assert.equal(values.get(key), "[]");
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[1].collections, []);
});

test("queued editor synchronization reads after publication, never sending its older shared flag", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const bodies: Array<{ collections: Array<{ shared?: boolean }> }> = [];
  globalThis.fetch = async (_url, init) => {
    if (init?.method !== "PATCH") return mirrorResponse();
    const body = JSON.parse(String(init?.body));
    bodies.push(body);
    if (bodies.length === 1) await gate;
    return new Response(JSON.stringify(body));
  };
  const first = publish();
  await new Promise((resolve) => setImmediate(resolve));
  const editor = sync.publishCollections();
  const completed = Promise.allSettled([first, editor]);
  release();
  assert.ok((await completed).every((item) => item.status === "fulfilled"));
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].collections[0].shared, true);
});

test("an already-saved community source remains idempotent after its remote item count grows past the cap", () => {
  values.set(
    key,
    JSON.stringify([
      { id: "saved", name: "Saved", sourceHandle: "creator", sourceId: "original", items: [] },
    ]),
  );
  const before = values.get(key);
  const result = collections.saveCommunityCollectionWithResult(
    {
      handle: "creator",
      id: "original",
      name: "Larger now",
      items: Array.from({ length: collections.MAX_COLLECTION_ITEMS + 1 }, (_, i) => ({
        id: `tt${i}`,
        name: "Fixture",
        type: "movie",
      })),
    },
    profile,
  );
  assert.equal(result.result.status, "already-present");
  assert.equal(result.id, "saved");
  assert.equal(values.get(key), before);
});

test("HTTP success cannot acknowledge a stale shared flag or a missing collection echo", async () => {
  const before = values.get(key);
  const stale = { id: "c", name: "Collection", shared: false, items: [{ id: "tt1" }] };
  for (const reply of [{ collections: [stale] }, {}]) {
    globalThis.fetch = async (_url, init) =>
      init?.method === "PATCH" ? Response.json(reply) : mirrorResponse();
    await assert.rejects(publish(), /did not confirm the requested/i);
    assert.equal(values.get(key), before);
  }
});

test("a clear response retaining the deleted collection never removes its local copy", async () => {
  const retained = [{ id: "c", name: "Published", shared: true, items: [] }];
  values.set(key, JSON.stringify(retained));
  globalThis.fetch = async (_url, init) =>
    init?.method !== "PATCH"
      ? mirrorResponse()
      : new Response(JSON.stringify({ collections: retained }));
  await assert.rejects(
    publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: "fixture" }),
    /confirm/i,
  );
  assert.equal(values.get(key), JSON.stringify(retained));
});

test("an account switch rejects a queued publication before any further network write", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  globalThis.fetch = async (_url, init) => {
    if (init?.method !== "PATCH") return mirrorResponse();
    writes++;
    await gate;
    return new Response(String(init?.body));
  };
  const first = publish();
  await new Promise((resolve) => setImmediate(resolve));
  const second = sync.publishCollections();
  const completed = Promise.allSettled([first, second]);
  globalThis.fixtureToken = "changed";
  release();
  const outcomes = await completed;
  assert.ok(outcomes.every((item) => item.status === "rejected"));
  assert.equal(writes, 1);
  assert.equal(JSON.parse(values.get(key)!)[0].shared, undefined);
});

test("verified owner absence allows local deletion without publishing local private collections", async () => {
  let patches = 0;
  let reads = 0;
  globalThis.fetch = async (_url, init) => {
    if (init?.method === "PATCH") patches++;
    else reads++;
    return new Response(
      JSON.stringify({ isOwner: true, handle: "fixture-owner", collections: [] }),
    );
  };
  await publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: "fixture" });
  assert.equal(values.get(key), "[]");
  assert.equal(patches, 0);
  assert.equal(reads, 1);
});

test("an unlisted mirror is removed while remote-only peers are preserved and local private peers are not published", async () => {
  const privateLocal = { id: "local-only", name: "Private", items: [] };
  values.set(key, JSON.stringify([{ id: "c", name: "Unlisted", items: [] }, privateLocal]));
  const peer = {
    id: "remote-only",
    name: "Other",
    shared: true,
    items: [{ id: "tt2", type: "movie", name: "Two" }],
    updatedAt: 9,
    createdAt: 1,
  };
  let patch: unknown;
  globalThis.fetch = async (_url, init) => {
    if (init?.method !== "PATCH")
      return new Response(
        JSON.stringify({
          isOwner: true,
          handle: "fixture-owner",
          collections: [{ id: "c", name: "Unlisted", items: [] }, peer],
        }),
      );
    patch = JSON.parse(String(init.body));
    return new Response(String(init.body));
  };
  await publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: "fixture" });
  assert.deepEqual((patch as { collections: unknown[] }).collections, [peer]);
  assert.deepEqual(JSON.parse(values.get(key)!), [privateLocal]);
});

test("unverified or unavailable account mirrors require explicit local-only deletion", async () => {
  const before = values.get(key);
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return new Response(
      JSON.stringify({ isOwner: false, handle: "fixture-owner", collections: [] }),
    );
  };
  await assert.rejects(
    publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: "fixture" }),
    (error) => error instanceof publication.CollectionMirrorUnavailableError,
  );
  assert.equal(values.get(key), before);
  globalThis.fetch = async () => {
    requests++;
    throw new Error("offline");
  };
  await assert.rejects(
    publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: "fixture" }),
    (error) => error instanceof publication.CollectionMirrorUnavailableError,
  );
  assert.equal(values.get(key), before);
  const beforeLocalOnly = requests;
  await publication.deleteCollectionAcknowledged({
    collectionId: "c",
    profile,
    token: null,
    localOnly: true,
  });
  assert.equal(values.get(key), "[]");
  assert.equal(requests, beforeLocalOnly);
});

test("refreshing the token keeps full-array writes serialized for the same Harbor account", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  globalThis.fetch = async (_url, init) => {
    writes++;
    if (writes === 1) await gate;
    return new Response(String(init?.body));
  };
  const first = publish();
  await new Promise((resolve) => setImmediate(resolve));
  globalThis.fixtureToken = "refreshed";
  const second = sync.publishCollections();
  const completed = Promise.allSettled([first, second]);
  await new Promise((resolve) => setImmediate(resolve));
  const overlapped = writes > 1;
  release();
  await completed;
  assert.equal(overlapped, false);
  assert.equal(writes, 2);
});

type Stored = Record<string, unknown> & { id: string };
/** An account that keeps what it is sent, whole, like the real one. An empty list has to be meant. */
function account(collections: Stored[] | undefined, read: () => Response | null = () => null) {
  const state = { collections, writes: 0 };
  globalThis.fetch = async (_url, init) => {
    if (init?.method !== "PATCH")
      return (
        read() ??
        Response.json({
          isOwner: true,
          handle: "fixture-owner",
          collections: state.collections,
        })
      );
    state.writes++;
    const { collections: sent, clearCollections } = JSON.parse(String(init.body));
    if (sent.length > 0 || clearCollections) state.collections = sent;
    return Response.json({ collections: state.collections });
  };
  return state;
}
const titled = (id: string, more: Record<string, unknown> = {}): Stored => ({
  id,
  name: id,
  items: [{ id: "tt9", type: "movie", name: "Nine" }],
  createdAt: 1,
  updatedAt: 5,
  ...more,
});
const names = (state: { collections?: Stored[] }) => state.collections?.map((entry) => entry.id);

test("the editor of a second PC keeps the collections that only the account knows", async () => {
  const other = titled("from the first PC", { shared: true, numbered: true, tags: ["heist"] });
  const server = account([other]);
  await sync.publishCollections();
  assert.deepEqual(names(server)?.sort(), ["c", "from the first PC"]);
  const kept = server.collections!.find((entry) => entry.id === other.id)!;
  for (const field of ["name", "shared", "numbered", "tags", "items", "updatedAt"])
    assert.deepEqual(kept[field], other[field], field);
});

test("sharing on a second PC keeps the collections that only the account knows", async () => {
  const server = account([titled("from the first PC", { shared: true })]);
  await publish();
  assert.deepEqual(names(server)?.sort(), ["c", "from the first PC"]);
  assert.equal(server.collections!.find((entry) => entry.id === "c")!.shared, true);
});

test("nothing is published when the account could not be read", async () => {
  for (const answer of [
    () => new Response("", { status: 503 }),
    () => Response.json({ isOwner: false, handle: "fixture-owner", collections: [] }),
    () => Response.json({ isOwner: true, handle: "fixture-owner", collections: null }),
  ]) {
    const server = account([titled("from the first PC")], answer);
    await assert.rejects(sync.publishCollections());
    await assert.rejects(publish());
    assert.equal(server.writes, 0);
    assert.equal(JSON.parse(values.get(key)!)[0].shared, undefined);
  }
});

test("somebody who never published can publish the first one", async () => {
  const server = account(undefined);
  await sync.publishCollections();
  assert.deepEqual(names(server), ["c"]);
  const fresh = account(undefined);
  await publish();
  assert.deepEqual(names(fresh), ["c"]);
});

test("a collection deleted on this PC goes from the account and does not come back", async () => {
  values.set(key, JSON.stringify([titled("c"), titled("stays")]));
  const server = account([titled("c", { shared: true }), titled("from the first PC")]);
  await publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: "fixture" });
  assert.deepEqual(names(server), ["from the first PC"]);
  await sync.publishCollections();
  assert.deepEqual(names(server)?.sort(), ["from the first PC", "stays"]);
});

test("of two copies of one collection the newer one is published", async () => {
  values.set(key, JSON.stringify([titled("c", { name: "old here", updatedAt: 5 })]));
  const server = account([titled("c", { name: "newer there", updatedAt: 6 })]);
  await sync.publishCollections();
  assert.equal(server.collections![0].name, "newer there");
  values.set(key, JSON.stringify([titled("c", { name: "newest here", updatedAt: 7 })]));
  await sync.publishCollections();
  assert.deepEqual(
    server.collections!.map((entry) => entry.name),
    ["newest here"],
  );
});

test("sharing takes effect also when the clock of this PC is slow", async () => {
  const server = account([titled("c", { updatedAt: Date.now() + 3_600_000 })]);
  await publish();
  assert.equal(server.collections![0].shared, true);
  await sync.publishCollections();
  assert.equal(server.collections![0].shared, true);
});

test("sharing from a PC with an older copy keeps the newer content of the account", async () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ id: `tt${i}`, type: "movie", name: `${i}` }));
  const two = six.slice(0, 2);
  values.set(key, JSON.stringify([titled("c", { name: "old", items: two, updatedAt: 5 })]));
  const server = account([titled("c", { name: "new", items: six, updatedAt: 6 })]);
  const inAccount = () => {
    const [{ name, items, shared, updatedAt }] = server.collections as any[];
    assert.ok(updatedAt > 6, "for the other PC this is the newest one");
    return [name, items.length, shared];
  };
  await publish();
  assert.deepEqual(inAccount(), ["new", 6, true]);
  const [here] = JSON.parse(values.get(key)!);
  assert.deepEqual([here.name, here.items.length, here.shared], ["old", 2, true]);
  await sync.publishCollections();
  assert.deepEqual(
    inAccount(),
    ["new", 6, true],
    "the old copy here is not newer for being shared",
  );
});

test("sharing one collection leaves the others as they are", async () => {
  values.set(key, JSON.stringify([titled("c"), titled("private")]));
  const server = account([]);
  await publish();
  assert.deepEqual(
    server.collections!.map((entry) => [entry.id, entry.shared === true, entry.updatedAt === 5]),
    [
      ["c", true, false],
      ["private", false, true],
    ],
  );
});

test("sharing sends the content of this PC when that is the newer one", async () => {
  values.set(key, JSON.stringify([titled("c", { name: "new", updatedAt: 6 })]));
  const server = account([titled("c", { name: "old", updatedAt: 5 })]);
  await publish();
  assert.deepEqual([server.collections![0].name, server.collections![0].shared], ["new", true]);
  const [here] = JSON.parse(values.get(key)!);
  assert.equal(here.updatedAt, server.collections![0].updatedAt, "both are the same copy now");
});

test("the last collections of the account are never cleared by an empty PC", async () => {
  values.set(key, "[]");
  const server = account([titled("from the first PC")]);
  await sync.publishCollections();
  assert.deepEqual(names(server), ["from the first PC"]);
});

test("too many together are refused instead of cut off", async () => {
  const server = account(
    Array.from({ length: collections.MAX_COLLECTIONS }, (_, index) => titled(`first ${index}`)),
  );
  await assert.rejects(sync.publishCollections(), /limit/i);
  await assert.rejects(publish(), /limit/i);
  assert.equal(server.writes, 0);
});

const copyOf = (id: string) => titled(id, { sourceHandle: "somebody", sourceId: `their ${id}` });

test("collections saved from other people are not sent, and one sent before goes", async () => {
  values.set(key, JSON.stringify([titled("mine"), copyOf("copy"), copyOf("sent before")]));
  const server = account([titled("sent before"), titled("from the first PC")]);
  await sync.publishCollections();
  assert.deepEqual(names(server)?.sort(), ["from the first PC", "mine"]);
});

test("many saved collections do not stand in the way of sharing one's own", async () => {
  const copies = Array.from({ length: collections.MAX_COLLECTIONS - 1 }, (_, i) => copyOf(`${i}`));
  values.set(key, JSON.stringify([titled("c"), ...copies]));
  const server = account([titled("from the first PC")]);
  await publish();
  assert.deepEqual(names(server)?.sort(), ["c", "from the first PC"]);
});

test("with nothing but saved collections on this PC only those leave the account", async () => {
  values.set(key, JSON.stringify([copyOf("sent before")]));
  const server = account([titled("sent before"), titled("from the first PC")]);
  await sync.publishCollections();
  assert.deepEqual(names(server), ["from the first PC"]);
  const alone = account([titled("sent before")]);
  await sync.publishCollections();
  assert.deepEqual(names(alone), []);
  const without = account([titled("from the first PC")]);
  await sync.publishCollections();
  assert.equal(without.writes, 0);
});

test("a saved collection that is removed here leaves the account as well", async () => {
  values.set(key, JSON.stringify([copyOf("c"), titled("stays here")]));
  const server = account([titled("c"), titled("from the first PC")]);
  await publication.deleteCollectionAcknowledged({ collectionId: "c", profile, token: "fixture" });
  assert.deepEqual(names(server), ["from the first PC"]);
  assert.deepEqual(names({ collections: JSON.parse(values.get(key)!) }), ["stays here"]);
});
