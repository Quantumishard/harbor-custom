import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";

const ANNAS = "harbor.sync-base-keys.v1.s_anna:prefs.shared";
const ROBINS = "harbor.sync-base-keys.v1.s_robin:prefs.shared";
/** The program's file with the keys. */
let file: Record<string, string> = { [ANNAS]: '{"tmdbKey":"a"}', [ROBINS]: '{"tmdbKey":"r"}' };

const page = Object.assign(new EventTarget(), {
  localStorage,
  setTimeout: () => 0,
  clearTimeout: () => {},
  __TAURI_INTERNALS__: {
    invoke: async (command: string, sent: { content: string }) => {
      if (command === "secrets_read") return JSON.stringify(file);
      if (command === "secrets_write") file = JSON.parse(sent.content);
    },
  },
});
Object.assign(globalThis, { window: page });

const { noteProfileDeleted } = await import("@/lib/profile-sync/roster-section");
const { flushSecrets, loadSecrets } = await import("@/lib/secret-store");

test("the keys of a removed profile leave the file, also when it is only read afterwards", async () => {
  localStorage.setItem(
    "harbor.sync.idmap",
    JSON.stringify({ p_anna: "s_anna", p_robin: "s_robin" }),
  );
  noteProfileDeleted("p_robin");
  await loadSecrets();
  await flushSecrets();
  assert.deepEqual(Object.keys(file), [ANNAS]);
});
