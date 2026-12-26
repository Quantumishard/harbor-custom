import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import { withEmptyParts } from "./helpers/scroll-page.ts";

const META = { id: "tt0111161", type: "movie", name: "The Shawshank Redemption" };

/** The big hit of the search with an award and a collection, and what its buttons did. */
async function show(run: (hit: { did: string[]; press: (name: string) => Promise<void> }) => void) {
  await withDomPage(async (page) => {
    const did: string[] = [];
    const parts = {
      "@/lib/view": {
        useView: () => ({
          openMeta: (meta: { id: string }) => did.push(`title ${meta.id}`),
          openAward: (type: string) => did.push(`award ${type}`),
        }),
      },
      "@/lib/i18n": {
        useT: () => (text: string, values?: { name: string }) =>
          text.replace("{name}", values?.name ?? ""),
      },
      "@/lib/context-menu": {
        useContextMenu: () => ({
          open: (_: unknown, item: { meta: { id: string } }) => did.push(`menu ${item.meta.id}`),
        }),
      },
      "@/lib/use-localized-overview": { useLocalizedOverview: () => "Two men in prison." },
      "@/lib/awards-catalog": { AWARD_CATALOG: { oscar: { shorthand: "Oscar" } } },
      "@/lib/awards-history": { mergeBundledAwards: () => [] },
      "@/lib/anime-awards": { parseAwardYear: () => 1994 },
      "@/lib/providers/wikidata": {
        useAwards: () => [],
        awardSummary: () => [{ type: "oscar", wins: 0, nominations: 7 }],
      },
      "@/components/icons/award-logo": { AwardLogo: () => null, laurelColorFor: () => "gold" },
    };
    const { AwardChips } = evaluateModule("src/components/award-chips.tsx", withEmptyParts(parts));
    const { TopMatch } = evaluateModule(
      "src/components/search/top-match.tsx",
      withEmptyParts({ ...parts, "@/components/award-chips": { AwardChips } }),
    );
    await page.render(
      <TopMatch
        match={{ kind: "movie", meta: META }}
        onClose={() => did.push("closed")}
        collection={{ name: "Prison films", onOpen: () => did.push("collection") }}
      />,
    );
    const button = (name: string) => {
      const all = [...page.document.querySelectorAll<HTMLElement>("button, [role=button]")];
      const found = all.find((el) =>
        (el.getAttribute("aria-label") ?? el.textContent)?.includes(name),
      );
      assert.ok(found, `a button for ${name}`);
      return found;
    };
    await run({
      did,
      press: async (name) => {
        await page.act(() => button(name).click());
      },
    });
  });
}

test("no button of the big hit lies inside another one", () =>
  show(() => {
    const inside = document.querySelectorAll(
      "button button, button [role=button], button [tabindex]",
    );
    assert.deepEqual(
      [...inside].map((el) => el.textContent),
      [],
    );
  }));

test("an award opens its page and the search closes", () =>
  show(async ({ did, press }) => {
    await press("Oscar");
    assert.deepEqual(did, ["award oscar", "closed"]);
  }));

test("the collection opens in the search, and only the collection", () =>
  show(async ({ did, press }) => {
    await press("Part of");
    assert.deepEqual(did, ["collection"]);
  }));

test("the card itself still opens the title, and has its menu everywhere", () =>
  show(async ({ did, press }) => {
    await press("Open The Shawshank Redemption");
    assert.deepEqual(did.splice(0), ["title tt0111161", "closed"]);
    const award = [...document.querySelectorAll("button")].find(
      (el) => el.textContent === "Oscar",
    )!;
    const menu = new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    award.dispatchEvent(menu);
    assert.deepEqual(did, ["menu tt0111161"]);
  }));
