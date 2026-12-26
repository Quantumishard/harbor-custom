import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Tauri turns requireLiteralLeadingDot on by default on unix, so the static scope
// never reaches the thumbnail cache under ~/.cache. Turning the flag off would
// fix the images and hand the WebView ~/.ssh with them, so the one directory is
// granted at runtime instead. The flag is left alone, which means it stays off
// on Windows, where the denylist is what keeps those directories out: Tauri
// registers each deny pattern canonicalized too, so the \\?\ form is covered.
// Reaching the same file through a different UNC alias is not, and denying UNC
// wholesale would cut off media libraries that live on a network share.
test("the thumbnail cache reaches the asset protocol without widening the scope", () => {
  const scope = JSON.parse(read("src-tauri/tauri.conf.json")).app.security.assetProtocol.scope;
  assert.equal(scope.requireLiteralLeadingDot, undefined);
  for (const path of [".ssh/**", ".aws/**", ".gnupg/**", ".netrc", ".git-credentials"]) {
    assert.ok(scope.deny.includes(`$HOME/${path}`), `${path} must stay denied`);
  }
  assert.match(read("src-tauri/src/lib.rs"), /thumb_cache::allow_asset_access\(app\.handle\(\)\)/);
  assert.match(
    read("src-tauri/src/thumb_cache.rs"),
    /asset_protocol_scope\(\)\s*\.allow_directory\(&dir, false\)/,
  );
});

const STANDARD_DIRS = [
  "$APPDATA",
  "$APPCACHE",
  "$APPLOCALDATA",
  "$TEMP",
  "$DOWNLOAD",
  "$AUDIO",
  "$VIDEO",
  "$PICTURE",
  "$DOCUMENT",
].flatMap((dir) => [dir, `${dir}/**`]);

test("the static asset scope is the app's own and the user's standard folders", () => {
  const scope = JSON.parse(read("src-tauri/tauri.conf.json")).app.security.assetProtocol.scope;
  assert.deepEqual(scope.allow, STANDARD_DIRS);
});

test("the main window's file permissions use the same standard folders", () => {
  const cap = JSON.parse(read("src-tauri/capabilities/default.json"));
  type Scoped = { identifier: string; allow: { path: string }[] };
  const scoped = (cap.permissions as (string | Scoped)[]).filter(
    (p): p is Scoped => typeof p === "object" && p.identifier.startsWith("fs:"),
  );
  assert.ok(scoped.length >= 10);
  for (const permission of scoped) {
    assert.deepEqual(
      permission.allow.map((entry) => entry.path),
      STANDARD_DIRS,
      permission.identifier,
    );
  }
});

test("folders the user picked are allowed again at startup and when settings change", () => {
  const lib = read("src-tauri/src/lib.rs");
  assert.match(lib, /fs_scope::allow_saved_settings\(app\.handle\(\)\)/);
  assert.match(lib, /fs_scope::fs_scope_allow,/);
  assert.match(
    read("src-tauri/src/settings_store.rs"),
    /fs_scope::allow_settings_content\(&app, &content\)/,
  );
  assert.match(read("src/main.tsx"), /allowStoredFsPaths\(\)/);
});
