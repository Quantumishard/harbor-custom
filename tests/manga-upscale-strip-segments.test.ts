import assert from "node:assert/strict";
import test from "node:test";
import { needsSegmentedUpscale, stripSegments } from "../src/lib/manga/upscale/strip-segments";

test("Asura's giant webtoon is divided without gaps or excessive decoded output", () => {
  for (const height of [15626, 16375, 15050, 460]) {
    assert.equal(needsSegmentedUpscale(690, height), height > 10000);
    let next = 0;
    for (const segment of stripSegments(690, height)) {
      assert.equal(segment.top, next);
      assert.ok(segment.from <= segment.top);
      assert.ok(segment.from + segment.inputHeight >= segment.top + segment.size);
      assert.ok(segment.from + segment.inputHeight <= height);
      assert.ok(690 * segment.inputHeight <= 1_000_000);
      next += segment.size;
    }
    assert.equal(next, height);
  }
  assert.equal(needsSegmentedUpscale(1106, 1600), false);
});
