import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

type Permission = string | { identifier: string; allow?: { path?: string; url?: string }[] };
type Capability = { identifier: string; windows: string[]; permissions: Permission[] };

const dir = new URL("../src-tauri/capabilities/", import.meta.url);
const capabilities: Capability[] = readdirSync(dir)
  .filter((name) => name.endsWith(".json"))
  .flatMap((name) => {
    const doc = JSON.parse(readFileSync(new URL(name, dir), "utf8"));
    return doc.capabilities ?? [doc];
  });

const grantsFor = (label: string) =>
  capabilities.filter((cap) => cap.windows.includes(label)).flatMap((cap) => cap.permissions);
const id = (permission: Permission) =>
  typeof permission === "string" ? permission : permission.identifier;

test("windows that load third-party pages get no plugin permissions", () => {
  for (const label of ["harbor-browser", "harbor-cf-solver", "source-verification-*"]) {
    assert.deepEqual(grantsFor(label), [], label);
  }
});

test("full file, network, shell, updater and process access stay with the main window", () => {
  for (const cap of capabilities) {
    if (cap.windows.length === 1 && cap.windows[0] === "main") continue;
    for (const permission of cap.permissions) {
      const name = id(permission);
      assert.ok(!/^(http|shell|updater|process|os):/.test(name), `${cap.identifier}: ${name}`);
      assert.notEqual(name, "fs:default", cap.identifier);
      if (typeof permission !== "string" && name.startsWith("fs:")) {
        for (const scope of permission.allow ?? []) {
          assert.ok(scope.path?.startsWith("$"), `${cap.identifier}: ${scope.path}`);
        }
      }
    }
  }
});

test("app windows keep the plugin calls their own code makes", () => {
  const ids = (label: string) => grantsFor(label).map(id);
  assert.ok(ids("harbor-pip").includes("opener:allow-open-url"));
  assert.ok(ids("harbor-pip").includes("core:window:allow-set-size"));
  for (const name of ["dialog:allow-open", "dialog:allow-save", "fs:allow-write-file"]) {
    assert.ok(ids("harbor-modal-overlay").includes(name), name);
  }
  for (const name of ["fs:allow-read-text-file", "fs:allow-write-text-file", "fs:allow-mkdir"]) {
    assert.ok(ids("harbor-dj").includes(name), name);
  }
});
