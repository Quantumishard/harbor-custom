import assert from "node:assert/strict";
import test from "node:test";
import { act, useEffect, useLayoutEffect } from "react";
import { withDomPage, type DomPage } from "./helpers/module-dom.ts";

globalThis.fetch = () => new Promise(() => {});
globalThis.requestAnimationFrame = (run) => setTimeout(run, 0, 0) as never;
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

// What is measured before the theme stands is measured in the wrong look, and all of it again after.
async function withSettings(
  run: (page: DomPage & { settings: typeof import("../src/lib/settings") }) => Promise<void>,
) {
  await withDomPage(async (page) => {
    const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: page.window.localStorage,
    });
    try {
      await run({ ...page, settings: await import("../src/lib/settings") });
    } finally {
      if (before) Object.defineProperty(globalThis, "localStorage", before);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });
}

test("the theme and the corners stand before any part of the page measures itself", () =>
  withSettings(async ({ document, render, settings: { SettingsProvider, useSettings } }) => {
    const root = document.documentElement;
    const looks: Array<Record<string, string | undefined>> = [];
    let update!: ReturnType<typeof useSettings>["update"];
    function Part() {
      const { settings, update: change } = useSettings();
      update = change;
      useLayoutEffect(() => {
        looks.push({
          layout: root.dataset.themeLayout,
          canvas: root.style.getPropertyValue("--color-canvas"),
          corners: root.style.getPropertyValue("--poster-radius"),
        });
      }, [settings.theme, settings.posterRadius]);
      return null;
    }
    await render(
      <SettingsProvider>
        <Part />
      </SettingsProvider>,
    );
    assert.ok(looks[0].layout);
    assert.ok(looks[0].canvas);
    assert.match(looks[0].corners ?? "", /px$/);
    await act(async () => update({ posterRadius: 3 }));
    assert.equal(looks.at(-1)?.corners, "3px");
  }));

test("a theme chosen in a window that puts the old one back while it closes is the one that stays", () =>
  withSettings(async ({ document, render, settings: { SettingsProvider, useSettings } }) => {
    const { applyTheme } = await import("../src/lib/theme");
    const canvas = () => document.documentElement.style.getPropertyValue("--color-canvas");
    let choose!: () => void;
    const seen: string[] = [];
    function Studio({ old }: { old: Parameters<typeof applyTheme>[0] }) {
      useEffect(
        () => () => {
          seen.push("closed");
          applyTheme(old);
        },
        [old],
      );
      return null;
    }
    function Page() {
      const { settings, update } = useSettings();
      choose = () => update({ theme: { ...settings.theme, preset: "nord" } });
      return settings.theme.preset === "nord" ? null : <Studio old={settings.theme} />;
    }
    await render(
      <SettingsProvider>
        <Page />
      </SettingsProvider>,
    );
    const first = canvas();
    await act(async () => choose());
    assert.deepEqual(seen, ["closed"]);
    assert.notEqual(canvas(), first);
  }));
