import assert from "node:assert/strict";
import test from "node:test";
import { parseM3u } from "../src/lib/iptv/m3u.ts";
import { parseXmltvTime } from "../src/lib/iptv/xmltv.ts";

const one = (extinf: string) =>
  parseM3u(`#EXTM3U\n#EXTINF:-1 ${extinf}\nhttps://cdn.example.com/one.ts`, "p")[0];

test("a catchup type is not used as the catch-up source", () => {
  assert.equal(one('tvg-id="a" catchup="shift",One').catchupSource, null);
  assert.equal(one('tvg-id="a" catchup="default",One').catchupSource, null);
});

test("a catchup URL or query template is kept as the catch-up source", () => {
  assert.equal(one('catchup="?utc={utc}&lutc={lutc}",One').catchupSource, "?utc={utc}&lutc={lutc}");
  assert.equal(
    one('catchup-source="https://cdn.example.com/arc/{utc}" catchup="shift",One').catchupSource,
    "https://cdn.example.com/arc/{utc}",
  );
});

test("a title with a quoted word before a comma is split at the first unquoted comma", () => {
  assert.equal(one('tvg-id="a" group-title="News",Show "Live", Now').name, 'Show "Live", Now');
});

test("XMLTV times without seconds parse", () => {
  assert.equal(parseXmltvTime("202611271930 +0000"), Date.UTC(2026, 10, 27, 19, 30, 0));
  assert.equal(parseXmltvTime("20261127193045 +0000"), Date.UTC(2026, 10, 27, 19, 30, 45));
});
