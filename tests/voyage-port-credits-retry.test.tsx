import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import { LATER, cacheParts, flaky, turns } from "./helpers/flaky-service.ts";

const credits = { cast: [], crew: [{ job: "Director", name: "Fritz Lang" }] };

for (const [name, ids, answers] of [
  ["the title could not be found", [null, "tmdb:movie:1"], [credits]],
  ["its credits did not come", ["tmdb:movie:1"], [null, credits]],
] as const) {
  test(`who made a film comes back when ${name} at first`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    const find = flaky(...ids);
    const { usePortCredits } = evaluateModule("src/components/voyage/port-hover-credits.ts", {
      ...cacheParts,
      "@/lib/providers/tmdb/tmdb-imdb-resolve": { tmdbIdFromImdb: () => find.fetch("find") },
      "@/lib/providers/tmdb/tmdb-title-credits": {
        tmdbTitleCredits: flaky(...answers).fetch,
        tmdbTitleCreditsCached: () => undefined,
      },
    });
    const film = { id: "tt1", type: "movie" };
    const Port = () => {
      const made = usePortCredits(film, "key");
      return <p>{made === undefined ? "waiting" : (made?.director ?? "none")}</p>;
    };
    await withDomPage(async ({ document, render, act }) => {
      const open = async (key: string) => {
        await render(<Port key={key} />);
        await act(turns);
        return document.querySelector("p")!.textContent;
      };
      assert.equal(await open("first"), "none", "nobody waits for good");
      assert.equal(await open("soon after"), "none");
      assert.equal(find.asked.length, 1, "once a minute for a title");
      t.mock.timers.tick(LATER);
      assert.equal(await open("later"), "Fritz Lang");
    });
  });
}
