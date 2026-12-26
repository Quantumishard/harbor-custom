import assert from "node:assert/strict";
import test from "node:test";
import { cacheParts } from "./helpers/flaky-service.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const nothing = () => null;
const blank = new Proxy({}, { get: () => nothing }) as Record<string, unknown>;
const shared = {
  "react-dom": { createPortal: (children: React.ReactNode) => children },
  "lucide-react": blank,
  "@/lib/i18n": { useT: () => (text: string) => text },
};
const WINDOW = { width: 1280, height: 800 };

const { AwardDetailModal } = evaluateModule("src/components/award-detail-modal.tsx", {
  ...shared,
  ...cacheParts,
  "@/components/icons/award-logo": blank,
  "@/components/icons/laurel": blank,
  "@/lib/cinemeta": blank,
  "@/lib/metadata-policy": blank,
  "@/lib/safe-fetch": blank,
  "@/lib/view": { useView: () => ({ openMeta: nothing }) },
});
const { GraphPanel } = evaluateModule("src/views/detail/graph-panel.tsx", {
  ...shared,
  "@/components/poster": blank,
  "@/lib/ratings/poster": blank,
});

const cards = {
  "the card of an award": (anchor: DOMRect) => (
    <AwardDetailModal type="oscar" entries={[]} anchor={anchor} onClose={nothing} />
  ),
  "the list a title's page opens": (anchor: DOMRect) => (
    <GraphPanel title="" anchor={anchor} onClose={nothing}>
      {null}
    </GraphPanel>
  ),
};

for (const [name, card] of Object.entries(cards)) {
  // The upper edge of the button. At 390 it stands on a person's page that was just opened.
  for (const top of [90, 390, 500, 700])
    test(`${name} stays in the window and next to its button at ${top}`, () =>
      withDomPage(async ({ document, window, render }) => {
        Object.assign(window, { innerWidth: WINDOW.width, innerHeight: WINDOW.height });
        const button = { left: 632, right: 808, width: 176, top, bottom: top + 56, height: 56 };
        await render(card(button as DOMRect));
        const { style } = document.querySelector<HTMLElement>("[role=dialog]")!;
        const most = Number.parseFloat(style.maxHeight);
        // With a lower edge it grows upwards, else downwards: a short one has to begin at its button.
        const upwards = style.bottom !== "";
        const upper = upwards
          ? WINDOW.height - Number.parseFloat(style.bottom) - most
          : Number.parseFloat(style.top);
        const lower = upper + most;
        assert.ok(upper >= 8 && lower <= WINDOW.height - 8, `from ${upper} to ${lower}`);
        const gap = upwards ? button.top - lower : upper - button.bottom;
        assert.ok(gap > 0 && gap <= 12, `${gap} from its button`);
      }));
}
