import assert from "node:assert/strict";
import test from "node:test";
import { cachedLibrary, invalidateLibraryCache, libraryIfChanged } from "../src/lib/stremio";

test("only the current library can seed Continue Watching, and provider revisions still refresh it", async (t) => {
  invalidateLibraryCache();
  t.after(invalidateLibraryCache);
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.assign(globalThis, { window: { location: new URL("https://example.org") } });
  t.after(() => {
    if (windowDescriptor) Object.defineProperty(globalThis, "window", windowDescriptor);
    else Reflect.deleteProperty(globalThis, "window");
  });
  let revision = 1,
    downloads = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const result = url.endsWith("/datastoreMeta")
      ? [["example", String(revision)]]
      : [{ _id: "example", name: "Version " + revision, downloads: ++downloads }];
    return new Response(JSON.stringify({ result }));
  });
  const first = await libraryIfChanged("first");
  assert.equal(cachedLibrary("first"), first);
  assert.equal(cachedLibrary("second"), undefined);
  assert.equal(cachedLibrary(null), undefined);
  assert.equal(await libraryIfChanged("first"), first);
  assert.equal(downloads, 1);
  revision++;
  const changed = await libraryIfChanged("first");
  assert.notEqual(changed, first);
  assert.equal(cachedLibrary("first"), changed);
  assert.equal(downloads, 2);
  await libraryIfChanged("second");
  assert.equal(cachedLibrary("first"), undefined);
  assert.equal(downloads, 3);
  invalidateLibraryCache();
  assert.equal(cachedLibrary("second"), undefined);
});
