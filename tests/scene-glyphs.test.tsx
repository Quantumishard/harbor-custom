import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { NavGlyph } from "../src/components/icons/nav-glyph";
import { MusicGlyph } from "../src/components/icons/music-glyph";
import { UiIcon } from "../src/components/ui-icon";

test("navigation and player SVGs survive parent updates and change with their icon", async () => {
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  const { window } = new JSDOM("<main></main>");
  const document = window.document;
  Object.assign(globalThis, { window, document });
  const main = document.querySelector("main")!;
  const root = createRoot(main);
  const render = (clock: string, change = false) =>
    flushSync(() =>
      root.render(
        <div>
          <NavGlyph name={change ? "movies" : "anime"} />
          <MusicGlyph name={change ? "video" : "speaker"} />
          <UiIcon name={change ? "library" : "favorite"} />
          <time>{clock}</time>
        </div>,
      ),
    );
  try {
    render("12:00");
    const icons = Array.from(main.querySelectorAll("svg"));
    assert.equal(icons.length, 3);
    const children = icons.map((icon) => icon.firstElementChild!);
    assert.ok(children.every(Boolean));
    render("12:01");
    assert.equal(main.querySelector("time")?.textContent, "12:01");
    assert.ok(children.every((child) => main.contains(child)));
    render("12:02", true);
    assert.ok(children.every((child) => !main.contains(child)));
  } finally {
    root.unmount();
    await new Promise<void>((resolve) => setImmediate(resolve));
    for (const key of ["window", "document"]) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
    window.close();
  }
});
