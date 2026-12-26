import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const KEY = "harbor.android.music.me";
const track = (id: string) => ({ id, title: id });

function engine(saved: string | null, fail = "") {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const storage = new Map(saved === null ? [] : [[KEY, saved]]);
  const mocks: Record<string, unknown> = {
    "@tauri-apps/api/core": {
      invoke: async (command: string, args: Record<string, unknown>) => {
        calls.push([command, args]);
        if (command === fail) throw new Error("no");
        return { call: calls.length };
      },
    },
    "@/lib/active-profile-id": { activeProfileId: () => "me" },
    "@/lib/player/android-mpv": { ANDROID_MPV_STATE: "state", androidCommand: async () => {} },
  };
  const { outputText } = ts.transpileModule(read("src/lib/music/android-engine.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} as Record<string, never> };
  new Function("require", "module", "exports", "localStorage", outputText)(
    (name: string) => mocks[name],
    module,
    module.exports,
    {
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    },
  );
  const command = (module.exports as Record<string, unknown>).androidMusicCommand as (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<unknown>;
  return { command, calls, storage };
}

test("the page's old phone library moves into the database once, newest like last", async () => {
  const phone = engine(
    JSON.stringify({ likedTracks: [track("new"), track("old")], recents: [track("r")], queue: [] }),
  );
  await phone.command("music_db_init", { profile: null, migration: { likedIds: ["x"] } });
  assert.deepEqual(
    phone.calls.map(([name, args]) => [name, (args.track as { id: string })?.id]),
    [
      ["music_db_init", undefined],
      ["music_set_liked", "old"],
      ["music_set_liked", "new"],
      ["music_db_init", undefined],
    ],
  );
  assert.deepEqual(phone.calls[0][1].migration, {
    likedIds: null,
    recents: [track("r")],
    queue: [],
  });
  assert.equal(phone.storage.size, 0);
  await phone.command("music_db_init", { profile: null });
  assert.equal(phone.calls.length, 5);
});

test("a failed move keeps the old phone library for the next start", async () => {
  const phone = engine(JSON.stringify({ likedTracks: [track("a")] }), "music_set_liked");
  await assert.rejects(phone.command("music_db_init", {}));
  assert.equal(phone.storage.size, 1);
});

test("an unreadable old phone library does not block music", async () => {
  const phone = engine("{");
  await phone.command("music_db_init", { profile: null });
  assert.equal(phone.calls.length, 1);
});

test("phones register every command the shared music library calls", () => {
  const registered = new Set(
    [...read("src-tauri/src/mobile.rs").matchAll(/crate::music::(music_\w+)/g)].map((m) => m[1]),
  );
  const used = [...read("src/lib/music/library.ts").matchAll(/"(music_\w+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 5);
  // Playlist files hold direct stream addresses, which phones do not play. Their buttons are hidden.
  assert.deepEqual(
    used.filter((name) => !name.startsWith("music_spotify_") && !registered.has(name)),
    ["music_import_m3u", "music_export_m3u"],
  );
});
