import assert from "node:assert/strict";
import test from "node:test";
import { searchPreviewAlbums } from "../src/lib/music/preview";

test("preview search finds the parent album and accepts its full navigation query", () => {
  const [result] = searchPreviewAlbums("  seAGlass   ", 1);
  assert.equal(result.item.title, "Low Tide");
  const query = result.item.title + " " + result.item.artist;
  assert.equal(searchPreviewAlbums(query, 1)[0], result);
  assert.equal(searchPreviewAlbums("coast tide", 1)[0], result);
  assert.equal(searchPreviewAlbums("night", 1).length, 1);
  assert.deepEqual(searchPreviewAlbums(" ", 10), []);
  assert.deepEqual(searchPreviewAlbums("not in the preview", 10), []);
});
