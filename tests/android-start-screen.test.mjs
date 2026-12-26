import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const script = readFileSync(
  new URL("../scripts/android-phone-project.mjs", import.meta.url),
  "utf8",
);

test("the phone project holds Android's logo until the page is there, whatever its line ends", () => {
  const block = script.slice(script.indexOf("app/src/main/java/app/harbor/MainActivity.kt"));
  const source = /\/(.*?[^\\])\/,/.exec(block)?.[1];
  assert.ok(source, "MainActivity is patched by pattern");
  const pattern = new RegExp(source);
  for (const end of ["\n", "\r\n"])
    assert.match(
      `    enableEdgeToEdge()${end}    super.onCreate(savedInstanceState)${end}  }${end}}`,
      pattern,
    );
  const logo = /getElementById\('([\w-]+)'\)/.exec(block)?.[1];
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(logo && page.includes(`id="${logo}"`), "it waits for a logo the page has");
  const limit = Number(/uptimeMillis\(\) \+ (\d+)/.exec(block)?.[1]);
  assert.ok(limit > 0 && limit < 5000, "Android calls an app stuck after five seconds");
});
