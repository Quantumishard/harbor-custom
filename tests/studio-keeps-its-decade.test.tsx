import assert from "node:assert/strict";
import test from "node:test";
import * as sessionState from "../src/lib/session-state.ts";
import { evaluateModule, quietImports, withDomPage, type DomPage } from "./helpers/module-dom.ts";

const { DecadesSection } = evaluateModule(
  "src/views/filter/brand-rails.tsx",
  quietImports({
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/session-state": sessionState,
    "./filter-key": evaluateModule("src/views/filter/filter-key.ts", {}),
  }),
);
const chosen = (page: DomPage) => page.document.querySelector(".is-on")?.textContent;
const open = (page: DomPage, name: string, mediaType: string) =>
  page.render(
    <DecadesSection
      key={name + mediaType}
      filter={{ kind: "studio", name, mediaType, id: name.length }}
      stats={{ first: { year: 1923 } }}
    />,
  );

test("a studio's page knows the decade one picked when one comes back", () =>
  withDomPage(async (page) => {
    await open(page, "Warner", "movie");
    assert.equal(chosen(page), "1920s");
    const nineties = [...page.document.querySelectorAll("button")].find(
      (button) => button.textContent === "1990s",
    )!;
    await page.act(() => nineties.click());
    assert.equal(chosen(page), "1990s");

    await open(page, "Warner", "series");
    assert.equal(chosen(page), "1920s", "the series have a choice of their own");
    await open(page, "A24", "movie");
    assert.equal(chosen(page), "1920s", "another studio too");
    await open(page, "Warner", "movie");
    assert.equal(chosen(page), "1990s");
  }));
