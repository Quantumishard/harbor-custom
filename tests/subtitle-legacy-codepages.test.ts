import assert from "node:assert/strict";
import test from "node:test";
import { decodeSubtitleBytesDetailed } from "../src/lib/subtitles/encoding.ts";
import { findActiveCue, parseSubtitle } from "../src/lib/subtitles/parser.ts";

// "Привет, как дела?" in Windows-1251.
const RUSSIAN_1251 = new Uint8Array([
  0x31, 0x0a, 0x30, 0x30, 0x3a, 0x30, 0x30, 0x3a, 0x30, 0x31, 0x2c, 0x30, 0x30, 0x30, 0x20, 0x2d,
  0x2d, 0x3e, 0x20, 0x30, 0x30, 0x3a, 0x30, 0x30, 0x3a, 0x30, 0x33, 0x2c, 0x30, 0x30, 0x30, 0x0a,
  0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x2c, 0x20, 0xea, 0xe0, 0xea, 0x20, 0xe4, 0xe5, 0xeb, 0xe0,
  0x3f, 0x0a,
]);

test("a Russian file in Windows-1251 decodes as Cyrillic", () => {
  const result = decodeSubtitleBytesDetailed(RUSSIAN_1251, { lang: "ru" });
  assert.equal(result.encoding, "windows-1251");
  assert.match(result.text, /Привет, как дела\?/);
});

test("cues separated by a whitespace-only line stay separate", () => {
  const srt = "1\n00:00:01,000 --> 00:00:02,000\nOne\n  \n2\n00:00:03,000 --> 00:00:04,000\nTwo\n";
  assert.deepEqual(
    parseSubtitle(srt, "srt").map((c) => c.text),
    ["One", "Two"],
  );
});

test("timestamps with three-digit hours parse", () => {
  const cues = parseSubtitle("1\n100:00:01,000 --> 100:00:02,000\nLate\n", "srt");
  assert.equal(cues[0]?.start, 360001);
});

test("a long cue stays visible under shorter overlapping ones", () => {
  const cues = [
    { start: 0, end: 10, text: "long" },
    { start: 2, end: 3, text: "a" },
    { start: 4, end: 5, text: "b" },
  ];
  assert.equal(findActiveCue(cues, 6)?.text, "long");
  assert.equal(findActiveCue(cues, 4.5)?.text, "b");
  assert.equal(findActiveCue(cues, 11), null);
});
