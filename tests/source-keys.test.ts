import assert from "node:assert/strict";
import test from "node:test";
import type { ScoredStream } from "@/lib/streams/types";
import { sourceKeys } from "@/views/play-picker/source-keys";

const source = (url: string, more: Partial<ScoredStream> = {}) =>
  ({ addonId: "one", url, title: "A film", ...more }) as ScoredStream;

test("a source keeps its line when better ones come in above it", () => {
  const [a, b, c] = [source("https://a"), source("https://b"), source("https://c")];
  const [, keyB] = sourceKeys([a, b]);
  assert.equal(sourceKeys([c, a, b])[2], keyB);
  assert.equal(sourceKeys([{ ...b }])[0], keyB, "also as a newer object");
});

test("no two lines share a key, not even for the same source twice", () => {
  const twice = source("https://a");
  const keys = sourceKeys([
    twice,
    { ...twice },
    source("https://a", { addonId: "two" }),
    source("https://a", { infoHash: "abc", fileIdx: 1 }),
    source("https://a", { infoHash: "abc", fileIdx: 2 }),
  ]);
  assert.equal(new Set(keys).size, 5);
});
