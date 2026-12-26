import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const transpiled = new Map<string, string>();

function transpile(file: string): string {
  let output = transpiled.get(file);
  if (output === undefined) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    output = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    transpiled.set(file, output);
  }
  return output;
}

// Runs one source file, named from the repository's root, with only the imports a test hands
// it. For components whose own imports do not load under Node (icons through import.meta.glob,
// Tauri, a whole screen behind them).
export function loadSource(
  file: string,
  dependencies: Record<string, unknown>,
): Record<string, unknown> {
  const output = transpile(file);
  const api: Record<string, unknown> = {};
  new Function("require", "exports", output)((name: string) => {
    assert.ok(name in dependencies, `Unexpected import ${name} in ${file}`);
    return dependencies[name];
  }, api);
  return api;
}
