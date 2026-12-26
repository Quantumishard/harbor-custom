import test from "node:test";
import assert from "node:assert/strict";
import { parseHtmlList } from "../src/lib/manga/sources/html-list-parser";

test("background manga lists preserve source selectors, fallback covers and pagination counts", () => {
  const list = {
    item: "article > section > a",
    link: "@href",
    title: "div:not([class]):last-child",
    cover: "img@src|source@srcset",
  };
  const html =
    '<article><section><a href="/book"><picture><source srcset="/art"><img></picture><div> Book  &amp;  Title </div></a><a>no link</a><a href="/next">Next</a></section></article>';
  assert.deepEqual(parseHtmlList({ html, list }), {
    count: 3,
    items: [
      { id: "/book", title: "Book & Title", cover: "/art" },
      { id: "/next", title: "Next", cover: undefined },
    ],
  });
});
