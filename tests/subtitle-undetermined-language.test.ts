import assert from "node:assert/strict";
import test from "node:test";
import { filterTracksByPreferredLanguage } from "../src/lib/subtitles/language";
import { subtitleTrackLanguageLabel } from "../src/lib/subtitles/track-label";

const sub = (id: string, lang: string | undefined) => ({ id, lang });

test("a track tagged as undetermined is kept like an untagged one", () => {
  const tracks = [sub("1", "und"), sub("2", "UND"), sub("3", undefined), sub("4", "ger")];
  assert.deepEqual(
    filterTracksByPreferredLanguage(tracks, ["English"]).map((t) => t.id),
    ["1", "2", "3"],
  );
});

test("the label and the filter agree on what an undetermined tag is", () => {
  for (const lang of ["und", "unknown", "Undetermined", " ", undefined]) {
    const track = sub("1", lang);
    assert.equal(subtitleTrackLanguageLabel(track), "Embedded");
    assert.equal(filterTracksByPreferredLanguage([track], ["English"]).length, 1);
  }
});
