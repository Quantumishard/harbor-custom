import assert from "node:assert/strict";
import test from "node:test";
import {
  looksLikeSpam,
  validateComment,
  COMMENT_COOLDOWN_MS,
} from "../src/views/profile/text-safety.ts";

test("emoji reactions are valid comments, including joined, modified and flag emoji", () => {
  for (const body of ["😭", "😭😭😭", "❤️", "👩🏽‍💻", "👨‍👩‍👧‍👦", "🇸🇦", "1️⃣", "جميل 😭😭😭", "Love it ❤️"]) {
    assert.equal(looksLikeSpam(body), false, body);
    assert.equal(validateComment(body, 0, COMMENT_COOLDOWN_MS), null, body);
  }
});

test("emoji support preserves URL, length, cooldown and non-emoji spam checks", () => {
  assert.equal(validateComment("😭", 1, COMMENT_COOLDOWN_MS), "cooldown");
  assert.equal(validateComment("😭".repeat(141), 0, COMMENT_COOLDOWN_MS), "too-long");
  assert.equal(validateComment("😭 https://example.com", 0, COMMENT_COOLDOWN_MS), "url");
  for (const body of ["!!!", "aaaaaaaaaaaa", "THIS IS ALL SHOUTING TEXT"])
    assert.equal(looksLikeSpam(body), true, body);
  assert.equal(validateComment("  ", 0, COMMENT_COOLDOWN_MS), "empty");
});

test("subdivision flags work and emoji do not dilute the punctuation check", () => {
  const scotland = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}";
  assert.equal(validateComment(scotland, 0, COMMENT_COOLDOWN_MS), null);
  assert.equal(looksLikeSpam("a.....😭😭"), true);
  assert.equal(looksLikeSpam("a..... 😭😭"), true);
});
