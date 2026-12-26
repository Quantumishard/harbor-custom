import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { act, renderElement } from "./helpers/picker-dom.tsx";
import "./helpers/window-keys.tsx";
import { inApp } from "./helpers/in-app.tsx";

const { MusicConnectionsProvider } = await import("../src/components/music/music-connections.tsx");
const { MusicMast } = await import("../src/components/music/music-mast.tsx");

async function pressLens(t: TestContext, typed: string) {
  const sent: string[] = [];
  const page = await renderElement(
    inApp(
      <MusicConnectionsProvider>
        <MusicMast initialQuery={typed} onSubmit={(query) => sent.push(query)} />
      </MusicConnectionsProvider>,
    ),
  );
  t.after(page.unmount);
  await act(() => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  const field = document.querySelector("[data-music-mast-search]");
  return { sent, writing: document.activeElement === field };
}

test("the lens of an empty music search puts the cursor in the field", async (t) => {
  assert.deepEqual(await pressLens(t, "  "), { sent: [], writing: true });
});

test("the lens of a filled music search searches", async (t) => {
  assert.deepEqual(await pressLens(t, " Nina Simone "), { sent: ["Nina Simone"], writing: false });
});
