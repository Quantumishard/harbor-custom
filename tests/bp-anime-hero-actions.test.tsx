import assert from "node:assert/strict";
import test from "node:test";
import type { ComponentType } from "react";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";
import { BP_TOKENS } from "../src/views/big-picture/bp-tokens.ts";

test("Anime in the TV view: the buttons keep a distance from the story above them", async () => {
  const { BpAnimeHeroActions } = evaluateModule(
    "src/views/big-picture/bp-anime-hero-actions.tsx",
    quietImports({
      "./bp-i18n": { useBpT: () => (text: string) => text },
      "./bp-action-style": { BP_ACTION_RING: "" },
    }),
  ) as { BpAnimeHeroActions: ComponentType<Record<string, unknown>> };
  await withDomPage(async ({ document, window, render }) => {
    // The page's own sheet, which draws every row out to the edges, after the spacing classes.
    const sheet = document.createElement("style");
    sheet.textContent = `.mt-\\[14px\\] { margin-top: 14px }\n${BP_TOKENS}`;
    document.head.append(sheet);
    await render(
      <div data-bp-root>
        <BpAnimeHeroActions phase="hero" subject={null} lead={null} resume={false} />
      </div>,
    );
    const row = document.querySelector("[data-bp-row]");
    assert.ok(row?.querySelector("button"));
    // 14px, and more on a television that draws everything larger.
    assert.match(window.getComputedStyle(row).marginTop, /^calc\(14px \+ /);
  });
});
