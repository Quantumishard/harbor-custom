import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { globSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import test from "node:test";

const ROOT = join(import.meta.dirname, "..");
const SKIP = new Set(["node_modules", "target", "vendor", "dist"]);
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const SELF = "tests/test-file-placement.test.ts";
const posix = (path: string) => path.split(sep).join("/");
// The files `pnpm test` hands to node --test, expanded from the script itself so the two cannot drift.
const script: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts.test;
const patterns = script.split(" ").filter((arg) => arg.startsWith("tests/"));
const RUNS = new Set(globSync(patterns, { cwd: ROOT }).map(posix));

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      // Dot folders hold tooling and nested checkouts, never tests pnpm should run.
      if (!SKIP.has(entry.name) && !entry.name.startsWith(".")) yield* walk(join(dir, entry.name));
    } else if (TEST_FILE.test(entry.name)) yield posix(relative(ROOT, join(dir, entry.name)));
  }
}

// Local scratch and build output that git ignores is nobody's lost test. Without git, nothing counts as ignored.
function gitIgnored(files: string[]): Set<string> {
  const args = ["check-ignore", "--stdin", "-z"];
  const { stdout } = spawnSync("git", args, {
    cwd: ROOT,
    input: files.join("\0"),
    encoding: "utf8",
  });
  return new Set((stdout ?? "").split("\0"));
}

test("every test file sits where pnpm test runs it", () => {
  const found = [...walk(ROOT)];
  // Both sides must see this file, so a broken walk or glob cannot pass by finding nothing.
  assert.ok(found.includes(SELF), "the walk did not reach this file");
  assert.ok(RUNS.has(SELF), `the test script globs do not match this file: ${script}`);
  const outside = found.filter((file) => !RUNS.has(file));
  const ignored = gitIgnored(outside);
  const stray = outside.filter((file) => !ignored.has(file));
  assert.deepEqual(stray, [], "move these into tests/ so pnpm test runs them");
});
