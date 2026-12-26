import assert from "node:assert/strict";
import test from "node:test";

// Written again, even with the value it has, either makes the browser style every element anew.
test("the page's language and direction are written only when they change", async () => {
  const written: string[] = [];
  const root = { now: { dir: "", lang: "" } };
  for (const name of ["dir", "lang"] as const)
    Object.defineProperty(root, name, {
      get: () => root.now[name],
      set: (value: string) => {
        written.push(`${name}=${value}`);
        root.now[name] = value;
      },
    });
  const before = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { documentElement: root },
  });
  try {
    const { setUiLanguage } = await import("../src/lib/i18n/store.ts");
    assert.deepEqual(written.splice(0), ["dir=ltr", "lang=en"]);
    setUiLanguage("en");
    assert.deepEqual(written.splice(0), []);
    setUiLanguage("ar");
    assert.deepEqual(written.splice(0), ["dir=rtl", "lang=ar"]);
    setUiLanguage("en");
    setUiLanguage("de");
    assert.deepEqual(written.splice(0), ["dir=ltr", "lang=en", "lang=de"]);
  } finally {
    if (before) Object.defineProperty(globalThis, "document", before);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
