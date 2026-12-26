import assert from "node:assert/strict";
import test from "node:test";
import {
  filterTracksByPreferredLanguage,
  languageName,
  normalizeLang,
} from "../src/lib/subtitles/language";

const sub = (id: string, lang: string | undefined) => ({ id, lang });

test("a track tagged enm (English with honorifics) counts as English", () => {
  assert.equal(normalizeLang("enm"), "en");
  assert.equal(normalizeLang("ENM"), "en");
  assert.equal(languageName("enm"), "English");
  const tracks = [sub("1", "enm"), sub("2", "jpn")];
  assert.deepEqual(
    filterTracksByPreferredLanguage(tracks, ["English"]).map((t) => t.id),
    ["1"],
  );
  assert.deepEqual(
    filterTracksByPreferredLanguage(tracks, ["Japanese"]).map((t) => t.id),
    ["2"],
  );
});
