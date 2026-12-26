import assert from "node:assert/strict";
import test from "node:test";

const globals = {
  addEventListener: () => {},
  window: globalThis,
  location: new URL("http://localhost/"),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
};
for (const [name, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

test("an account that did not answer is told apart from one without addons", async (t) => {
  const { gatherCatalogAddons } = await import("../src/lib/addons.ts");
  let failures = 0;
  const gather = (key: string) => gatherCatalogAddons(key, () => void failures++);

  const request = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
  assert.deepEqual(await gather("down"), []);
  assert.equal(failures, 1);

  request.mock.mockImplementation(async () => new Response('{"result":{"addons":[]}}'));
  assert.deepEqual(await gather("empty"), []);
  assert.equal(failures, 1);
});
