import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { forgetStremboxdSession } from "../src/lib/letterboxd/forget-session";
import { parseStoredSettings } from "../src/lib/settings/load";

// Stremboxd's backend is not a public API: its addon addresses come from stremboxd.com only.
// https://github.com/HarborCommunity/Harbor/issues/246

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test("no code calls the Stremboxd backend", () => {
  const callers = sources("src").filter((path) =>
    readFileSync(path, "utf8").includes("api.stremboxd.com"),
  );
  assert.deepEqual(callers, []);
});

test("the token an earlier version saved is forgotten", () => {
  const stored = new Map([["harbor.letterboxd.session.v1", '{"userToken":"fixture"}']]);
  const previous = globalThis.localStorage;
  globalThis.localStorage = { removeItem: (key: string) => stored.delete(key) } as Storage;
  try {
    forgetStremboxdSession();
  } finally {
    globalThis.localStorage = previous;
  }
  assert.equal(stored.size, 0);
});

test("saved Letterboxd settings keep the username and drop the Stremboxd address", () => {
  const { settings } = parseStoredSettings(
    JSON.stringify({
      letterboxd: {
        enabled: true,
        mode: "full",
        username: "fixture",
        encodedConfig: "eyJ1IjoieCJ9",
      },
    }),
  );
  assert.deepEqual(settings.letterboxd, { enabled: true, username: "fixture" });
});
