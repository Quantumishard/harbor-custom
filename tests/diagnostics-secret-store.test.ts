import assert from "node:assert/strict";
import test from "node:test";

const secretsFile = JSON.stringify({
  "harbor.plugin.secret.v1.demo.pin": "987654321",
  "harbor.trakt.session.v1": JSON.stringify({ accessToken: "trakt-access-1", expiresAt: 1 }),
});
Object.assign(globalThis, {
  window: {
    __TAURI_INTERNALS__: {
      invoke: async (command: string) => (command === "secrets_read" ? secretsFile : null),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  },
  localStorage: {
    length: 0,
    key: () => null,
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  },
});

test("redaction values include secrets that only secrets.json holds", async () => {
  const { loadSecrets } = await import("../src/lib/secret-store");
  const { collectRedactionValues } = await import("../src/lib/diagnostics/collect-runtime");
  await loadSecrets();
  assert.deepEqual(collectRedactionValues(), ["trakt-access-1", "987654321"]);
});
