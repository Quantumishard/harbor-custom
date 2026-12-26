import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";
import { FAILURES, LATER, cacheParts, flaky, json, turns } from "./helpers/flaky-service.ts";

const FILE = "src/components/award-detail-modal.tsx";

for (const [name, failure] of FAILURES) {
  test(`the title an award was won for comes back after ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
    let up = false;
    const service = flaky(() =>
      up ? json({ metas: [{ id: "tt1", name: "Metropolis" }] }) : failure,
    );
    const { useWorkMeta } = evaluateModule(
      FILE,
      quietImports({
        ...cacheParts,
        "@/lib/metadata-policy": { addonOnlyMetadata: () => false },
        "@/lib/safe-fetch": { safeFetch: service.fetch },
      }),
      `${readFileSync(FILE, "utf8")}\nexport { useWorkMeta };`,
    );
    const Work = () => <p>{useWorkMeta({ workTitle: "Metropolis" }, false)?.name ?? "-"}</p>;
    await withDomPage(async ({ document, render, act }) => {
      const open = async (key: string) => {
        await render(<Work key={key} />);
        await act(turns);
        return document.querySelector("p")!.textContent;
      };
      assert.equal(await open("first"), "-");
      const asked = service.asked.length;
      assert.equal(await open("soon after"), "-");
      assert.equal(service.asked.length, asked, "once a minute for a title");
      up = true;
      t.mock.timers.tick(LATER);
      assert.equal(await open("later"), "Metropolis");
    });
  });
}
