import { test } from "node:test";
import assert from "node:assert/strict";

test("LAN HTTP playback can create UUIDs when the browser only exposes getRandomValues", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "crypto")!;
  const getRandomValues = crypto.getRandomValues.bind(crypto);
  Object.defineProperty(globalThis, "crypto", {
    value: { getRandomValues },
    configurable: true,
  });
  try {
    await import("../src/lib/random-uuid");
    const ids = new Set(Array.from({ length: 32 }, () => crypto.randomUUID()));
    assert.equal(ids.size, 32);
    for (const id of ids)
      assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  } finally {
    Object.defineProperty(globalThis, "crypto", original);
  }
});
