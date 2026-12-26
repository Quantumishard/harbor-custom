import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

// Half past midnight here is still the day before in UTC, so a date counted in UTC shows.
process.env.TZ = "Asia/Tokyo";
const dates = await import("../src/lib/dates.ts");

const nothing = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : () => null) });

test("the history writes the day of a view the way this PC writes dates, in its own time zone", async () => {
  const { HistoryEpisodeCard } = evaluateModule(
    "src/views/library/history-episode-card.tsx",
    new Proxy(
      {
        "@/lib/dates": dates,
        "@/lib/i18n": { useT: () => (key) => key },
        "@/lib/settings": { useSettings: () => ({ settings: {} }) },
        "@/lib/view": { useView: () => ({ openMeta() {} }) },
        "@/lib/context-menu": {
          useContextMenu: () => ({ open() {} }),
          useContextTarget: () => () => {},
        },
      },
      { has: () => true, get: (own, key) => own[key] ?? nothing },
    ),
  );
  const watchedAt = new Date(2026, 2, 4, 0, 30).getTime();
  assert.equal(new Date(watchedAt).getUTCDate(), 3);
  await withDomPage(async (page) => {
    await page.render(
      React.createElement(HistoryEpisodeCard, {
        entry: { key: "tt1", meta: { id: "tt1", type: "movie", name: "Dune" }, watchedAt },
      }),
    );
    const lines = [...page.document.querySelectorAll("p")].map((p) => p.textContent);
    const day = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(watchedAt));
    assert.ok(lines.includes(day), `${day} is not among ${JSON.stringify(lines)}`);
  });
});
