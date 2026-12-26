import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isAssText, retimeAss } from "../src/lib/subtitles/autosync/ass-retime.ts";
import {
  alignmentOutcome,
  coversWholeFilm,
  largestShiftSec,
  type NativeAlignment,
} from "../src/lib/subtitles/autosync/timing-match.ts";
import { isOwnGeneratedSyncTrack } from "../src/lib/subtitles/autosync/active-scope.ts";

const cues = [
  { start: 60, end: 62, text: "a" },
  { start: 3000, end: 3002, text: "b" },
];
const segment = (offsetSec: number, ratio = 1, fromSec = 0, toSec = 3.4e38) => ({
  fromSec,
  toSec,
  offsetSec,
  ratio,
});
const found = (segments: NativeAlignment["segments"], span = 1): NativeAlignment => ({
  status: "matched",
  segments,
  score: 0.8,
  lead: 0.5,
  trackLanguage: null,
  heardSec: 180,
  span,
});

test("a confident match is applied without asking, whatever correction it needs", () => {
  const late = alignmentOutcome(found([segment(-3.4)]), cues, "builtin");
  assert.equal(late?.decision.decision, "apply");
  assert.equal(late?.decision.bindingRule, "embedded-text-reference");
  const speed = alignmentOutcome(found([segment(0.1, 25 / 24)]), cues, "speech");
  assert.equal(speed?.decision.decision, "apply");
  assert.equal(speed?.decision.bindingRule, "speech-timing");
  const cut = alignmentOutcome(
    found([segment(0, 1, 0, 1800), segment(-20, 1, 1800)]),
    cues,
    "builtin",
  );
  assert.equal(cut?.candidate?.kind, "piecewise");
  assert.equal(largestShiftSec(cues, cut!.candidate!), 20);
  assert.equal(cut!.candidate!.kind === "piecewise" && cut!.candidate!.segments[1].toSec, Infinity);
});

test("a viewer who reviews audio corrections is asked first", () => {
  const speech = alignmentOutcome(found([segment(4)]), cues, "speech", false);
  assert.equal(speech?.decision.decision, "offer");
  const builtin = alignmentOutcome(found([segment(4)]), cues, "builtin", false);
  assert.equal(builtin?.decision.decision, "apply");
});

test("nothing is applied when nothing fits or nothing could be compared", () => {
  for (const status of ["different", "unavailable"] as const) {
    assert.equal(alignmentOutcome({ ...found([]), status }, cues, "builtin"), null);
  }
});

test("a subtitle that already lines up is left alone", () => {
  assert.equal(
    alignmentOutcome(found([segment(0.1)]), cues, "builtin")?.decision.bindingRule,
    "already-good",
  );
  // Speech is less exact, so half a second is within its own error.
  assert.equal(
    alignmentOutcome(found([segment(0.5)]), cues, "speech")?.decision.decision,
    "refuse",
  );
  assert.equal(
    alignmentOutcome(found([segment(0.5)]), cues, "builtin")?.decision.decision,
    "apply",
  );
});

test("part of a torrent gives a provisional delay but never a speed change", () => {
  const early = alignmentOutcome(found([segment(4)], 0.2), cues, "speech");
  assert.equal(early?.bestEffort, true);
  assert.equal(early?.decision.bindingRule, "speech-timing-partial");
  assert.equal(alignmentOutcome(found([segment(4, 1.001)], 0.2), cues, "speech"), null);
  assert.equal(coversWholeFilm(found([segment(4)], 0.2)), false);
  assert.equal(coversWholeFilm(found([segment(4)], 0.8)), true);
});

const script = `[Script Info]
ScriptType: v4.00+
[V4+ Styles]
Style: Default,Arial,20
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:10.00,0:00:12.50,Default,,0,0,0,,{\\pos(10,20)\\t(0,500,\\fs30)}One, two
Comment: 3,0:59:59.50,1:00:01.00,Default,,0,0,0,,note
Dialogue: 0,1:00:10.00,1:00:12.00,Default,,0,0,0,,Last`;

test("styled subtitles keep every style and effect when their lines move", () => {
  assert.equal(isAssText(script), true);
  assert.equal(isAssText("1\n00:00:01,000 --> 00:00:02,000\n[Script Info] said aloud"), false);
  const moved = retimeAss(script, { kind: "affine", offsetSec: 1.25, ratio: 1 });
  assert.equal(
    moved,
    script
      .replace("0:00:10.00,0:00:12.50", "0:00:11.25,0:00:13.75")
      .replace("0:59:59.50,1:00:01.00", "1:00:00.75,1:00:02.25")
      .replace("1:00:10.00,1:00:12.00", "1:00:11.25,1:00:13.25"),
  );
});

test("a cut moves only the styled lines after it, and none before zero", () => {
  const moved = retimeAss(script.replaceAll("\n", "\r\n"), {
    kind: "piecewise",
    segments: [
      { fromSec: 0, toSec: 1800, offsetSec: -11, ratio: 1 },
      { fromSec: 1800, toSec: Infinity, offsetSec: -30, ratio: 1 },
    ],
  });
  assert.match(moved, /Dialogue: 0,0:00:00\.00,0:00:01\.50,Default/);
  assert.match(moved, /Dialogue: 0,0:59:40\.00,0:59:42\.00,Default/);
  assert.equal(moved.split("\r\n").length, script.split("\n").length);
});

test("a retimed styled track still belongs to auto sync", () => {
  const path = "C:/temp/harbor-subs/autosync-1.ass";
  const track = { title: "Synced (ASS)", external: true, externalFilename: path };
  assert.equal(isOwnGeneratedSyncTrack(track as never, path), true);
});

test("built-in subtitles are tried first, for torrents and proxied sources too", () => {
  const hook = readFileSync(
    new URL("../src/views/player/hooks/use-auto-sync.ts", import.meta.url),
    "utf8",
  );
  const run = hook.slice(hook.indexOf("const beginRun"));
  const builtin = run.indexOf("alignWithBuiltinSubtitles(media)");
  const speech = run.indexOf("await listenTo(nativeSessionId)");
  const older = run.indexOf("await readEmbeddedReference(");
  assert.ok(builtin > 0 && builtin < speech && speech < older);
  assert.doesNotMatch(run.slice(0, builtin), /if \(!isTorrent\) \{/);
});
