import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

test("the sentence that explains a listening room may take a second line", () =>
  withDomPage(async ({ document, render }) => {
    const { ListenTogetherCta } = evaluateModule(
      "src/components/together-modal/listen-together-cta.tsx",
      quietImports({ "@/lib/i18n": { useT: () => (text: string) => text } }),
    );
    await render(<ListenTogetherCta room={null} listeners={0} isHost={false} />);
    const sentence = [...document.querySelectorAll("span")].find((el) =>
      el.textContent?.startsWith("Same relay"),
    )!;
    assert.ok(!sentence.matches(".truncate, .whitespace-nowrap, [class*='line-clamp-1']"));
  }));
