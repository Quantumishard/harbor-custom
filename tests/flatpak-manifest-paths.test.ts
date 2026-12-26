import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as yaml from "yaml";

type Source =
  | string
  | { type?: string; path?: string; paths?: string[]; dest?: string; skip?: string[] };
type Module = string | { modules?: Module[]; sources?: Source[]; "build-commands"?: string[] };

const root = fileURLToPath(new URL("..", import.meta.url));
const manifestPath = resolve(root, "flatpak/site.harbor.Harbor.yml");
// Produced by an earlier build command, so never in a checkout.
const BUILT = ["tools/linux-hdr-probe/libharbor-linux-hdr.so"];

const repoPath = (file: string) => relative(root, file).replaceAll("\\", "/");

// Relative paths in a shell command; absolute and $VAR paths point outside the checkout.
const commandPaths = (command: string) =>
  command
    .split(/\s+/)
    .map((token) => token.replace(/^["'(]+|["');]+$/g, ""))
    .filter((token) => /^[\w.-]+(\/[\w.@*-]+)+$/.test(token))
    .map((token) => token.replace(/\/\*$/, ""));

function collect(modules: Module[], base: string, refs: Set<string>, commands: string[]) {
  for (const module of modules) {
    if (typeof module === "string") {
      const file = resolve(base, module);
      refs.add(repoPath(file));
      if (existsSync(file)) {
        collect([JSON.parse(readFileSync(file, "utf8"))], dirname(file), refs, commands);
      }
      continue;
    }
    collect(module.modules ?? [], base, refs, commands);
    const sources = (module.sources ?? []).map((source) =>
      typeof source === "string" ? { path: source } : source,
    );
    for (const source of sources) {
      for (const path of [source.path, ...(source.paths ?? [])]) {
        if (path) refs.add(repoPath(resolve(base, path)));
      }
    }
    const checkout = sources.find(
      (source) => source.type === "dir" && resolve(base, source.path ?? "") === resolve(root),
    );
    if (!checkout) continue;
    // Skipped folders and other sources' dest folders do not come from the checkout.
    const outside = [
      ...(checkout.skip ?? []),
      ...sources.flatMap((source) => (source.dest ? [source.dest] : [])),
    ];
    for (const path of (module["build-commands"] ?? []).flatMap(commandPaths)) {
      commands.push(path);
      if (BUILT.includes(path)) continue;
      if (outside.some((dir) => path === dir || path.startsWith(dir + "/"))) continue;
      refs.add(path);
    }
  }
}

test("every repository path the Flatpak manifest builds from exists", () => {
  const manifest = yaml.parse(readFileSync(manifestPath, "utf8")) as { modules: Module[] };
  const refs = new Set<string>();
  const commands: string[] = [];
  collect(manifest.modules, dirname(manifestPath), refs, commands);

  assert.ok(refs.has("src-tauri/tauri.flatpak.conf.json"));
  assert.ok(refs.has("flatpak/shared-modules/intltool/intltool-0.51.json"));
  for (const built of BUILT) assert.ok(commands.includes(built), `${built} is no longer built`);
  assert.deepEqual(
    [...refs].filter((path) => !existsSync(resolve(root, path))),
    [],
  );
});
