import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseStoredSettings } from "@/lib/settings/load";

function source(path: string): string {
  return readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
}

test("friend avatars have an optional persistent poster row as well as hover previews", () => {
  const poster = source("components/pick-card.tsx");
  const tv = source("components/tv-card.tsx");
  const title = source("components/poster-title.tsx");
  assert.match(title, /flex min-h-9 flex-col justify-end/);
  assert.match(title, /Math.max\(36, 26 \* scale \* 1.375\)/);
  const caption = poster.slice(poster.indexOf("data-poster-card-caption"));
  assert.ok(
    caption.indexOf("preferredTitle || translatedTitle || meta.name") <
      caption.indexOf("<PosterFriendRatings"),
    "pictures follow the title",
  );
  assert.match(title, /reserveFriendRow \? \{ height: posterTitleHeight\(scale\) \}/);
  assert.match(caption, /posterTitle\([\s\S]*?settings.showPosterFriendRatings/);
  assert.match(poster, /!kids && settings.showPosterFriendRatings &&[\s\S]*?<PosterFriendRatings/);
  assert.doesNotMatch(tv, /data-friend-review-row|<FriendReviewBadges/);
  assert.match(
    poster,
    /hasPeeked && inCardHover !== "none"[\s\S]*?group-hover:opacity-100[\s\S]*?<FriendReviewBadges/,
  );
  assert.match(source("components/pick-card/custom-hover.tsx"), /!preview && showFriendReviews &&/);
  assert.match(source("components/hover-preview/block.tsx"), /<FriendReviewBadges/);
  assert.match(source("components/hover-preview/marquee.tsx"), /<FriendReviewBadges/);
  assert.match(
    source("themes/midnight/components/MidnightHoverPreview.tsx"),
    /<FriendReviewBadges/,
  );
});

test("all hover styles remain selectable and survive settings reloads", () => {
  const gallery = source("views/settings/hover-style-preview.tsx");
  for (const style of [
    "default",
    "marquee",
    "elegant",
    "frosted",
    "cinema",
    "spotlight",
    "custom",
  ]) {
    assert.ok(gallery.includes(`"${style}"`), `${style} can be selected`);
    const { settings } = parseStoredSettings(
      JSON.stringify({
        cardHoverStyle: style,
        hoverPreviewEnabled: false,
        _hoverPreviewOnByDefault: true,
      }),
    );
    assert.equal(settings.cardHoverStyle, style);
    assert.equal(settings.hoverPreviewEnabled, false);
  }
});

test("Peek defaults to on and existing disabled settings are migrated once", () => {
  assert.equal(parseStoredSettings(null).settings.hoverPreviewEnabled, true);
  const { settings } = parseStoredSettings(
    JSON.stringify({
      hoverPreviewEnabled: false,
      cardHoverStyle: "marquee",
    }),
  );
  assert.equal(settings.hoverPreviewEnabled, true);
  assert.equal(settings._hoverPreviewOnByDefault, true);
  assert.equal(settings.cardHoverStyle, "marquee");
  const afterOptOut = parseStoredSettings(
    JSON.stringify({ ...settings, hoverPreviewEnabled: false }),
  );
  assert.equal(afterOptOut.settings.hoverPreviewEnabled, false);
});

test("poster friend ratings default on and preserve explicit opt-out", () => {
  assert.equal(parseStoredSettings(null).settings.showPosterFriendRatings, true);
  assert.equal(parseStoredSettings(JSON.stringify({})).settings.showPosterFriendRatings, true);
  assert.equal(
    parseStoredSettings(JSON.stringify({ showPosterFriendRatings: false })).settings
      .showPosterFriendRatings,
    false,
  );
});
