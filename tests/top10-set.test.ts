import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setTop10Metas, useTop10Version } from "../src/lib/top10-set";

test("hidden Top 10 marks have a stable snapshot while enabled cards see the current list", () => {
  function Version({ enabled }: { enabled?: boolean }) {
    return String(useTop10Version(enabled));
  }
  const read = (enabled?: boolean) => renderToStaticMarkup(createElement(Version, { enabled }));
  const hidden = read(false);
  const initial = read();
  try {
    setTop10Metas([{ id: "movie-1", name: "One" }]);
    assert.equal(read(false), hidden);
    assert.notEqual(read(), initial);
    assert.equal(read(true), read());
  } finally {
    setTop10Metas([]);
  }
});
