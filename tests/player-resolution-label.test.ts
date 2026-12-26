import assert from "node:assert/strict";
import test from "node:test";
import { realQualityLabel } from "../src/lib/player/resolution-label.ts";

const label = (size: string) => {
  const [width, height] = size.split("x").map(Number);
  return realQualityLabel(width, height);
};

test("a full frame keeps the name of its standard", () => {
  assert.equal(label("7680x4320"), "4K");
  assert.equal(label("3840x2160"), "4K");
  assert.equal(label("2560x1440"), "1440p");
  assert.equal(label("1920x1080"), "1080p");
  assert.equal(label("1280x720"), "720p");
  assert.equal(label("854x480"), "480p");
  assert.equal(label("640x360"), "SD");
});

test("a film with its black bars cut off is named by its width", () => {
  assert.equal(label("3840x1600"), "4K");
  assert.equal(label("4096x1716"), "4K");
  assert.equal(label("1920x804"), "1080p");
  assert.equal(label("1280x536"), "720p");
});

test("a picture trimmed a few pixels on every side keeps its standard", () => {
  assert.equal(label("3832x1600"), "4K", "the 4K scope film of the report");
  assert.equal(label("3836x2076"), "4K");
  assert.equal(label("1916x800"), "1080p");
  assert.equal(label("1276x532"), "720p");
  assert.equal(label("852x356"), "480p");
  assert.equal(label("2880x2152"), "4K", "a 4:3 picture is named by its height");
  assert.equal(label("1440x1072"), "1080p");
});

test("a size between two standards is not rounded up", () => {
  assert.equal(label("3440x1440"), "1440p", "ultrawide 1440p is not 4K");
  assert.equal(label("2048x858"), "1080p");
  assert.equal(label("1600x900"), "720p");
  assert.equal(label("1280x1024"), "720p");
  assert.equal(label("1024x576"), "480p");
  assert.equal(label("720x404"), "SD");
});

test("one known side is enough, and no size gives no label", () => {
  assert.equal(label("0x2160"), "4K");
  assert.equal(label("1920x0"), "1080p");
  assert.equal(label("0x0"), null);
});
