import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { renderElement } from "./helpers/picker-dom.tsx";
import "./helpers/window-keys.tsx";
import { inApp } from "./helpers/in-app.tsx";
import type { FeedItem } from "../src/lib/feed.ts";

const { DiscoveryQueueCta } = await import("../src/components/discovery-queue-cta.tsx");

/** The strip is 190 high and its pictures are drawn 1.12 times as large. */
const HEIGHT = 190 * 1.12;

async function pictureOn(t: TestContext, ratio: number, background: string): Promise<string> {
  const before = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = ratio;
  t.after(() => {
    globalThis.devicePixelRatio = before;
  });
  const items = [
    { meta: { id: "tt0407887", type: "movie", name: "The Departed", background } },
  ] as FeedItem[];
  const page = await renderElement(inApp(<DiscoveryQueueCta items={items} />));
  t.after(page.unmount);
  return document.querySelector("button img")!.getAttribute("src")!;
}

for (const ratio of [1, 1.5, 2])
  test(`a wide picture fills the height of the strip on a screen of ${ratio}`, async (t) => {
    const src = await pictureOn(t, ratio, "https://image.tmdb.org/t/p/original/departed.jpg");
    const high = (Number(/\/w(\d+)\//.exec(src)?.[1]) * 9) / 16;
    const need = HEIGHT * ratio;
    assert.ok(high > need * 0.85, `${high} high where ${need} are needed`);
    assert.ok(high < need * 2, `${high} high where ${need} are needed`);
  });

test("the small picture of the add-ons is still enough on a screen of 1.5", async (t) => {
  const url = "https://images.metahub.space/background/medium/tt0407887/img";
  assert.equal(await pictureOn(t, 1.5, url), url.replace("medium", "small"));
});
