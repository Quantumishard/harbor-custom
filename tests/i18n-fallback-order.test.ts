// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { parseCatalog } from "../scripts/check-i18n.mjs";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import ar from "../src/lib/i18n/locales/ar.ts";
import uiFallback from "../src/lib/i18n/locales/ui-fallback.ts";

const ROOT = new URL("../", import.meta.url);
const AR_SOURCE = readFileSync(new URL("src/lib/i18n/locales/ar.ts", ROOT), "utf8");

// Every `ar/<topic>` module spread into the catalog, by its import name.
function topicImports(): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of AR_SOURCE.matchAll(/^import (\w+) from "\.\/(ar\/[^"]+)";/gm))
    map.set(m[1], m[2]);
  return map;
}

test("Arabic topic translations are not overwritten by the English ui-fallback", async () => {
  const overwritten: string[] = [];
  for (const [name, path] of topicImports()) {
    if (!new RegExp(`^\\s*\\.\\.\\.${name},`, "m").test(AR_SOURCE)) continue;
    const mod = (await import(new URL(`src/lib/i18n/locales/${path}.ts`, ROOT).href))
      .default as Record<string, string>;
    for (const [key, value] of Object.entries(mod)) {
      if (key in uiFallback && ar[key] !== value && ar[key] === uiFallback[key]) {
        overwritten.push(`${path}: ${key}`);
      }
    }
  }
  assert.deepEqual(
    overwritten.slice(0, 10),
    [],
    `${overwritten.length} Arabic strings show in English`,
  );
});

test("plural pairs are not definitions of the base phrase", () => {
  const { entries } = parseCatalog('const pairs = { "{n} votes": ["{n} voto", "{n} votos"] };');
  assert.deepEqual(entries, []);
});

test("each language has one translation per key across its joined topics", () => {
  const conflicts: string[] = [];
  for (const { code } of LANGUAGES) {
    const seen = new Map<string, { file: string; value: string }>();
    function visit(url: URL) {
      const { entries, spreads, imports } = parseCatalog(readFileSync(url, "utf8"));
      for (const { key, value } of entries) {
        const first = seen.get(key);
        if (first && first.value !== value) {
          conflicts.push(`${code}: ${key} in ${first.file} and ${url.pathname}`);
        }
        seen.set(key, { file: url.pathname, value });
      }
      for (const { name } of spreads) {
        const path = imports.get(name);
        // Shared English fallbacks deliberately yield to language-specific entries.
        if (!path.endsWith("-fallback")) visit(new URL(`${path}.ts`, url));
      }
    }
    visit(new URL(`src/lib/i18n/locales/${code}.ts`, ROOT));
  }
  assert.deepEqual(conflicts.slice(0, 10), [], `${conflicts.length} conflicting translations`);
});
