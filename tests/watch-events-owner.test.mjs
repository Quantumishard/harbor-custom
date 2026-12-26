import assert from "node:assert/strict";
import test from "node:test";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
};
globalThis.window = new EventTarget();
globalThis.window.localStorage = globalThis.localStorage;

const events = await import("../src/lib/watch-events.ts");

const nuvio = (user, slot) =>
  store.set(
    "harbor.nuvio.state.v1",
    JSON.stringify({ activeProfileIndex: slot, session: { user: { id: user } } }),
  );
const use = (provider) => {
  store.set("harbor.account-provider", provider);
  window.dispatchEvent(new Event("harbor:account-provider-changed"));
};
const watch = (id) => events.recordWatchEvent({ id, type: "movie", name: id, at: 1 });
const listed = () => events.listWatchEvents().map((e) => e.id);

test("what is watched in Nuvio stays with that Nuvio person", () => {
  store.set(
    "harbor.profiles.v1",
    JSON.stringify({ activeId: "a", profiles: [{ id: "a", isPrimary: true }] }),
  );
  let told = 0;
  const off = events.subscribeWatchEvents(() => told++);

  use("stremio");
  watch("tt1");
  nuvio("n", 1);
  use("nuvio");
  assert.deepEqual(listed(), []);
  watch("tt2");

  nuvio("n", 2);
  window.dispatchEvent(new Event("harbor:nuvio-state-changed"));
  assert.deepEqual(listed(), []);
  watch("tt3");

  use("stremio");
  assert.deepEqual(listed(), ["tt1"]);
  assert.equal(told, 7);

  off();
  use("nuvio");
  assert.equal(told, 7);
  assert.deepEqual(listed(), ["tt3"]);
});
