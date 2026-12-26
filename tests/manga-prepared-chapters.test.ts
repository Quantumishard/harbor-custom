import assert from "node:assert/strict";
import test from "node:test";
import { PreparedChapters } from "../src/lib/manga/prepared-chapters.ts";

test("prepared chapter descriptors are consumed once and scoped to their profile and chapter", () => {
  const c = new PreparedChapters<string>();
  c.put("profile1:manga:chapter2", "pages");
  assert.equal(c.take("profile2:manga:chapter2"), undefined);
  assert.equal(c.take("profile1:manga:chapter1"), undefined);
  assert.equal(c.take("profile1:manga:chapter2"), "pages");
  assert.equal(c.take("profile1:manga:chapter2"), undefined);
});

test("expired and evicted descriptors do not supply stale signed URLs", () => {
  let now = 0;
  const c = new PreparedChapters<string>(100, 2, () => now);
  c.put("a", "old");
  c.put("b", "current");
  c.put("c", "next");
  assert.equal(c.take("a"), undefined);
  assert.equal(c.take("b"), "current");
  now = 100;
  assert.equal(c.take("c"), undefined);
  c.put("d", "fresh");
  c.discard("d");
  assert.equal(c.take("d"), undefined);
});
