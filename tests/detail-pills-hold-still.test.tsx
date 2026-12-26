import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const { HeroPillRow } = evaluateModule("src/views/detail/hero-pill-row.tsx", {});

test("the place for a title's length and ratings is there before they are", async () => {
  await withDomPage(async ({ document, render }) => {
    const row = () => {
      const [early, late] = document.querySelector("[data-hero-pills]")!.children;
      return [early, late];
    };
    await render(<HeroPillRow late={null}>{<b>2001</b>}</HeroPillRow>);
    const [early, late] = row();
    const place = late.className;
    assert.equal(early.textContent, "2001");
    assert.equal(late.textContent, "");
    await render(<HeroPillRow late={<i>7.7</i>}>{<b>2001</b>}</HeroPillRow>);
    assert.ok(row()[0] === early && row()[1] === late, "nothing is put in between");
    assert.equal(late.textContent, "7.7");
    assert.equal(late.className, place);
  });
});

test("awards stand beside the pills, which keep clear of them", async () => {
  await withDomPage(async ({ document, render }) => {
    const pills = () => document.querySelector("[data-hero-pills]")!;
    await render(<HeroPillRow late={null}>2001</HeroPillRow>);
    const without = pills().className;
    assert.equal(pills().nextElementSibling, null);
    await render(
      <HeroPillRow late={null} awards={<b>Oscar</b>}>
        2001
      </HeroPillRow>,
    );
    assert.equal(pills().nextElementSibling?.textContent, "Oscar");
    assert.notEqual(pills().className, without);
  });
});
