import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

// The glass look of a profile asks for a blur on every surface of the page, also on the ones inside
// each other. No build has ever shown it; what so many blurs cost has to be measured first.
const NOT_YET = '[data-profile-ui~="glass"] :is(';

/** The step `vite build` runs over the stylesheet that imports Tailwind: @tailwindcss/vite calls it. */
function buildStep(): (css: string) => { code: string } {
  const plugin = fileURLToPath(new URL("../node_modules/@tailwindcss/vite", import.meta.url));
  return createRequire(`${realpathSync(plugin)}/package.json`)("@tailwindcss/node").optimize;
}

function rulesWithBlur(css: string): { selector: string; properties: string[] }[] {
  return css
    .split("}")
    .map((rule) => {
      const open = rule.lastIndexOf("{");
      return {
        selector: rule.slice(0, open).trim(),
        properties: rule
          .slice(open + 1)
          .split(";")
          .map((declaration) => declaration.split(":")[0].trim()),
      };
    })
    .filter(({ properties }) => properties.some((name) => name.endsWith("backdrop-filter")));
}

test("the build keeps every backdrop-filter of the main stylesheet", (t) => {
  // The raw file still holds Tailwind's own at-rules, which the step reports and leaves alone.
  t.mock.method(console, "warn", () => {});
  const source = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  const built = rulesWithBlur(buildStep()(source).code);

  assert.ok(built.length > 0, "expected blur rules in src/index.css");
  // WebView2 only reads the plain property, so a rule left with the prefixed one alone does nothing there.
  assert.deepEqual(
    built
      .filter(({ properties }) => !properties.includes("backdrop-filter"))
      .map(({ selector }) => selector)
      .filter((selector) => !selector.startsWith(NOT_YET)),
    [],
    "write -webkit-backdrop-filter before backdrop-filter: in the other order the build drops the plain one",
  );
});
