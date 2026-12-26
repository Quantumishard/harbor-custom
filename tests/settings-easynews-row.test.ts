import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { hiccups, signedIn, url } from "./helpers/addon-accounts";
import { evaluateModule, quietImports } from "./helpers/module-dom";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const store = await import("../src/lib/addon-store.ts");

const { ManualAddonCard } = evaluateModule(
  "src/views/settings/streaming-panel.tsx",
  quietImports({
    "@/lib/addon-store": store,
    "@/lib/i18n": { useT: () => (text: string) => text },
    "./kit": {
      SettingRow: ({ warn, children }: { warn?: string; children: ReactNode }) =>
        createElement(
          "section",
          null,
          warn && createElement("p", { role: "alert" }, warn),
          children,
        ),
    },
  }),
);

/** Settings with the row of an add-on whose maker configures it at `easynews.example`. */
async function openSettings() {
  const root = createRoot(document.getElementById("root")!);
  await act(async () =>
    root.render(
      createElement(ManualAddonCard, {
        title: "Easynews+",
        blurb: "",
        configureUrl: "https://easynews.example/configure",
      }),
    ),
  );
  const buttons = () => [...document.querySelectorAll("button")].map((b) => b.textContent);
  return {
    buttons,
    press: (name: string) =>
      act(async () => [...document.querySelectorAll("button")][buttons().indexOf(name)].click()),
    alert: () => document.querySelector("[role=alert]")?.textContent,
    close: () => act(async () => root.unmount()),
  };
}

test("the row of an add-on knows it again and takes it out of the account", async () => {
  const account = signedIn("a");
  await store.installFromUrl("https://easynews.example/my-login/manifest.json");
  await store.installFromUrl(url("another"));
  const settings = await openSettings();
  assert.ok(settings.buttons().includes("Remove"));
  account.hiccup = hiccups["an answer 503"];
  await settings.press("Remove");
  assert.equal(settings.alert(), "Couldn't remove. Try again.");
  assert.equal(account.list.length, 3);
  await settings.press("Remove");
  assert.ok(!settings.buttons().includes("Remove"));
  assert.equal(settings.alert(), undefined);
  assert.deepEqual(account.ids(), ["a", "another"]);
  await settings.close();
});
