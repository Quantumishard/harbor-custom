import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";

test("poster pins recover from invalid storage and retain the last saved value on write failure", async (t) => {
  const key = "harbor:title-posters";
  localStorage.setItem(key, '{"broken":123,"existing":"poster-a"}');
  const { getTitlePoster, setTitlePoster, clearTitlePoster } =
    await import("../src/lib/title-poster.ts");
  assert.equal(getTitlePoster("broken"), undefined);
  assert.equal(getTitlePoster("existing"), "poster-a");
  assert.equal(setTitlePoster("existing", "poster-b"), true);
  const blocked = t.mock.method(localStorage, "setItem", () => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  assert.equal(setTitlePoster("existing", "poster-c"), false);
  assert.equal(clearTitlePoster("existing"), false);
  assert.equal(getTitlePoster("existing"), "poster-b");
  assert.deepEqual(JSON.parse(localStorage.getItem(key)), { existing: "poster-b" });
  blocked.mock.restore();
  assert.equal(clearTitlePoster("existing"), true);
  assert.equal(getTitlePoster("existing"), undefined);
  assert.deepEqual(JSON.parse(localStorage.getItem(key)), {});
});
