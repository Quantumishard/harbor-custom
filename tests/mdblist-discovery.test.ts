import assert from "node:assert/strict";
import test from "node:test";
import { loadSource } from "./helpers/load-source.ts";
import { parseMdblistUrl } from "../src/lib/library-groups.ts";
import type * as Search from "../src/lib/providers/mdblist-discovery.ts";
import type * as Lists from "../src/lib/providers/mdblist-lists.ts";

test("popular and searched list pages use canonical ids and encode queries", async () => {
  const requests: URL[] = [];
  const api = loadSource("src/lib/providers/mdblist-discovery.ts", {
    "@/lib/safe-fetch": {
      safeFetch: async (url: string) => {
        requests.push(new URL(url));
        return {
          ok: true,
          json: async () => [
            null,
            { id: 3, name: "Test", items: 10 },
            { id: 3, name: "Duplicate" },
          ],
        };
      },
    },
  }) as typeof Search;
  await assert.rejects(api.discoverLists(" ", ""));
  const result = await api.discoverLists("key", "");
  assert.equal(requests[0].pathname, "/lists/top");
  assert.deepEqual(
    result.lists.map((l) => l.url),
    ["https://mdblist.com/lists/3"],
  );
  await api.discoverLists("key", " A&B ", 30);
  assert.equal(requests[1].pathname, "/lists/search");
  assert.equal(requests[1].searchParams.get("query"), "A&B");
  assert.equal(requests[1].searchParams.get("offset"), "30");
});

test("server order survives paging and sorted caches stay separate", async () => {
  const requests: URL[] = [];
  const api = loadSource("src/lib/providers/mdblist-lists.ts", {
    "@/lib/library-groups": { parseMdblistUrl },
    "@/lib/safe-fetch": {
      safeFetch: async (url: string) => {
        requests.push(new URL(url));
        return {
          ok: true,
          json: async () => ({
            items: [
              { id: 1, mediatype: "show", rank: 9, title: "A" },
              { id: 2, mediatype: "movie", rank: 1, title: "B" },
            ],
            pagination: { next_cursor: "a+b" },
          }),
        };
      },
    },
  }) as typeof Lists;
  const url = "https://mdblist.com/lists/3";
  const order = { sort: "title", order: "asc", title: "A B" } as const;
  const first = await api.fetchMdblistPage("key", url, undefined, false, order);
  assert.deepEqual(
    first.items.map((i) => i.name),
    ["A", "B"],
  );
  await api.fetchMdblistPage("key", url, first.cursor, false, order);
  const params = requests[1].searchParams;
  assert.equal(params.get("cursor"), "a+b");
  assert.equal(params.get("filter_title"), "A B");
  assert.equal(params.get("sort"), "title");
  assert.equal(params.get("order"), "asc");
  await api.fetchMdblistPage("key", url, undefined, false, { ...order, order: "desc" });
  assert.equal(requests[2].searchParams.has("cursor"), false);
  const regular = await api.fetchMdblistPage("key", url);
  assert.deepEqual(
    regular.items.map((i) => i.name),
    ["B", "A"],
  );
});
