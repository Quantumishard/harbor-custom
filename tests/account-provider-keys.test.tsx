import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

test("the buttons on an account card are not shut inside another button", async () => {
  await withDomPage(async ({ document, window, render, act }) => {
    Object.assign(globalThis, { localStorage: window.localStorage });
    const updates: unknown[] = [];
    const { AccountProviderPanel } = evaluateModule(
      "src/views/settings/account/account-provider-panel.tsx",
      {
        "lucide-react": { Check: () => null, LogIn: () => null },
        "@/lib/i18n": { useT: () => (text: string) => text },
        "@/lib/auth": { useStremioUser: () => null },
        "@/lib/settings": {
          useSettings: () => ({
            settings: { accountProvider: "nuvio" },
            update: (change: unknown) => updates.push(change),
          }),
        },
        "@/assets/stremio.png": "",
        "@/assets/nuvio.png": "",
        "@/lib/nuvio/nuvio-client": { isNuvioSignedIn: () => false, loadNuvioState: () => ({}) },
        "@/lib/local-cw": { sanitizeStremioLocalCw: () => {} },
        "@/components/auth-modal": { AuthModal: () => <p id="stremio-sign-in" /> },
        "@/components/nuvio-auth-modal": { NuvioAuthModal: () => <p id="nuvio-sign-in" /> },
        "../shared": { Section: ({ children }: React.PropsWithChildren) => <div>{children}</div> },
        "../ui": {
          SButton: ({ children, onClick }: React.PropsWithChildren<{ onClick: () => void }>) => (
            <button onClick={onClick}>{children}</button>
          ),
        },
      },
    );
    await render(<AccountProviderPanel />);
    const stop = 'button, [role="button"], [tabindex]';
    const buttons = [...document.querySelectorAll<HTMLElement>("button")];
    assert.equal(buttons.length, 4);
    assert.equal(buttons.filter((button) => button.parentElement!.closest(stop)).length, 0);

    // The card itself still answers the mouse.
    await act(() => document.querySelector<HTMLElement>("h3")!.click());
    assert.deepEqual(updates, [{ accountProvider: "stremio" }]);
    await act(() => buttons[0]!.click());
    assert.equal(document.querySelectorAll("#stremio-sign-in").length, 1);
    assert.equal(updates.length, 1, "signing in does not switch the provider");
  });
});
