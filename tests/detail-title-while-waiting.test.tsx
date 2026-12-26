import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import { NoSizes, titleLogoParts } from "./helpers/title-logo.ts";

Object.assign(globalThis, { ResizeObserver: NoSizes });

const { TitlePlate } = evaluateModule("src/views/detail/title-plate.tsx", titleLogoParts());

test("a title whose details take long is named while one waits", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await withDomPage(async ({ document, render, act }) => {
    const named = () => {
      const name = document.querySelector("h1");
      return name?.classList.contains("opacity-100") ? name.textContent : null;
    };
    await render(<TitlePlate title="Somewhere" />);
    await act(() => t.mock.timers.tick(800));
    assert.equal(named(), null, "a quick answer brings the logo, so the name would only flash");
    await act(() => t.mock.timers.tick(200));
    assert.equal(named(), "Somewhere");
    await render(<TitlePlate title="Somewhere" logo="logo.png" />);
    assert.equal(named(), "Somewhere", "until the logo is really there");
    await act(() => {
      document.querySelector("img")!.dispatchEvent(new window.Event("load"));
    });
    assert.equal(named(), null);
    await render(<TitlePlate title="Elsewhere" />);
    assert.equal(named(), null, "the next title waits again");
    await act(() => t.mock.timers.tick(1000));
    assert.equal(named(), "Elsewhere");
  });
});
