// @ts-expect-error Node test types are outside the browser tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are outside the browser tsconfig.
import test from "node:test";
import {
  desiredSubtitleIsEmbedded,
  pickDesiredSubtitleTrack,
  subtitleAutoSelectionSignature,
} from "../src/lib/subtitles/track-selection.ts";

test("late language discovery invalidates selection and enables embedded selection", () => {
  const track = { id: "1", lang: "", external: false };
  const before = subtitleAutoSelectionSignature([track]);
  assert.equal(pickDesiredSubtitleTrack([track], ["en"], true), null);
  track.lang = "eng";
  assert.notEqual(subtitleAutoSelectionSignature([track]), before);
  assert.equal(pickDesiredSubtitleTrack([track], ["en"], true)?.id, "1");
});

test("aligned external results cannot outrank preferred embedded subtitles", () => {
  const embedded = { id: "1", lang: "en", external: false };
  const external = {
    id: "2",
    lang: "en",
    external: true,
    prepared: true,
    autoSelectionEligible: true,
    timingStatus: "aligned" as const,
    matchScore: 100,
  };
  assert.equal(pickDesiredSubtitleTrack([external, embedded], ["en"], true)?.id, "1");
  assert.equal(pickDesiredSubtitleTrack([external, embedded], ["en"], false)?.id, "2");
  assert.equal(pickDesiredSubtitleTrack([external], ["en"], true)?.id, "2");
});

test("embedded forced tracks outrank late external subtitles in the same language", () => {
  const tracks = [
    { id: "foreign", lang: "ar", external: false },
    { id: "forced", lang: "en", external: false, forced: true },
    { id: "external", lang: "en", external: true, prepared: true, autoSelectionEligible: true },
  ];
  assert.equal(pickDesiredSubtitleTrack(tracks, ["en"], true)?.id, "forced");
  assert.equal(desiredSubtitleIsEmbedded(tracks, ["en"], true), true);
  assert.equal(pickDesiredSubtitleTrack(tracks, ["en"], false)?.id, "external");
  assert.equal(pickDesiredSubtitleTrack(tracks, ["fr"], true), null);
  const full = { id: "full", lang: "eng", external: false };
  assert.equal(pickDesiredSubtitleTrack([...tracks, full], ["en"], true)?.id, "full");
  assert.equal(pickDesiredSubtitleTrack([...tracks, full], ["en"], true, true)?.id, "forced");
});

test("desiredSubtitleIsEmbedded mirrors the track pick used by autoload gating", () => {
  const embedded = { id: "1", lang: "en", external: false };
  const alignedExternal = {
    id: "2",
    lang: "en",
    external: true,
    prepared: true,
    autoSelectionEligible: true,
    timingStatus: "aligned" as const,
    matchScore: 100,
  };
  assert.equal(desiredSubtitleIsEmbedded([embedded, alignedExternal], ["en"], true), true);
  assert.equal(desiredSubtitleIsEmbedded([embedded, alignedExternal], ["en"], false), false);
});

test("a better language match keeps external candidates selectable", () => {
  const embedded = { id: "1", lang: "en", external: false };
  const arabicExternal = {
    id: "2",
    lang: "ar",
    external: true,
    prepared: true,
    autoSelectionEligible: true,
  };
  assert.equal(desiredSubtitleIsEmbedded([embedded, arabicExternal], ["ar", "en"], true), false);
  assert.equal(desiredSubtitleIsEmbedded([embedded, arabicExternal], ["ar"], true), false);
});

test("only a forced embedded track still protects the selection", () => {
  assert.equal(desiredSubtitleIsEmbedded([], ["en"], true), false);
  assert.equal(
    desiredSubtitleIsEmbedded(
      [{ id: "1", lang: "en", external: false, forced: true }],
      ["en"],
      true,
    ),
    true,
  );
});

test("an excluded embedded picture track cannot win automatic selection", () => {
  const bitmap = { id: "pgs", external: false, lang: "eng", autoSelectionEligible: false };
  const text = {
    id: "text",
    external: true,
    lang: "eng",
    prepared: true,
    autoSelectionEligible: true,
  };
  assert.equal(pickDesiredSubtitleTrack([bitmap, text], ["en"], true)?.id, "text");
  assert.equal(desiredSubtitleIsEmbedded([bitmap], ["en"], true), false);
});
