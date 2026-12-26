import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cssRules } from "./helpers/css-rules.ts";

test("on the Kids page a row fades out beside its cards, not over them", () => {
  const row = new Map(
    cssRules(readFileSync("src/index.css", "utf8"))
      .filter((rule) => rule.selectors.includes('[data-kids="on"] .harbor-row-track'))
      .flatMap((rule) => rule.body.split(";"))
      .map((line) => line.split(/:(.*)/s).map((part) => part.trim()) as [string, string]),
  );
  for (const mask of ["mask-image", "-webkit-mask-image"]) {
    const [, start, end] = /#000 (\d+)px,\s*#000 calc\(100% - (\d+)px\)/.exec(row.get(mask)!)!;
    const room = parseFloat(row.get("padding-inline") ?? "0");
    assert.ok(Number(start) <= room && Number(end) <= room, `${mask}: room of ${room}px`);
  }
  // The room is taken back outside, so the first card stays under its heading, also after a move.
  assert.equal(row.get("margin-inline"), `-${row.get("padding-inline")}`);
  assert.equal(row.get("scroll-padding-inline"), row.get("padding-inline"));
});
