import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import * as ReactDOM from "react-dom";
import { evaluateModule, quietImports, withDomPage, type DomPage } from "./helpers/module-dom.ts";
import { saveSettings } from "../src/views/profile/profile-api.ts";

const OPENED = {
  handle: "made-up",
  alias: "One",
  description: "old words",
  slogan: "old slogan",
  pronouns: "",
  shareActivity: false,
  friendsVisibility: "everyone",
  private: false,
  showJoinDate: true,
};

type InputProps = { onChange: (event: { target: { value: string } }) => void };

/** The page that edits the profile, on an account that another device changed since it was opened. */
async function editing(
  changedElsewhere: object,
  work: (page: DomPage, type: (from: string, to: string) => Promise<void>) => Promise<void>,
) {
  const account: Record<string, unknown> = { ...OPENED, ...changedElsewhere };
  const calls = { patches: 0, saved: [] as unknown[], closed: 0, arranged: 0 };
  const real = globalThis.fetch;
  globalThis.fetch = (async (_input: string, init?: RequestInit) => {
    calls.patches += 1;
    Object.assign(account, JSON.parse(String(init?.body)));
    return Response.json(account);
  }) as typeof fetch;
  const { ProfileSettings } = evaluateModule(
    "src/views/profile/profile-settings.tsx",
    quietImports({
      "react-dom": ReactDOM,
      "@/lib/i18n": { useT: () => (key: string) => key },
      "@/lib/settings": { useSettings: () => ({ settings: {}, update() {} }) },
      "@/lib/together/provider": { useTogether: () => ({ setDisplayName() {} }) },
      "@/lib/profiles": { useProfiles: () => ({}) },
      "@/lib/social/dm-preferences": { useDmPrefs: () => ({}) },
      "@/lib/social/profile-audio": { audioTimes: () => ({}), parseProfileAudio: () => null },
      "@/lib/social/watch-sharing": {
        liveSwitchState: () => ({}),
        useSharesWatchActivity: () => false,
      },
      "./shown-badges-picker": { pickableBadges: () => [] },
      "./profile-api": { saveSettings },
    }),
  );
  try {
    await withDomPage(async (page) => {
      page.window.Element.prototype.scrollTo = () => {};
      await page.render(
        React.createElement(ProfileSettings, {
          summary: OPENED,
          onSaved: (next: unknown) => calls.saved.push(next),
          onClose: () => (calls.closed += 1),
          onArrange: () => (calls.arranged += 1),
        }),
      );
      await work(page, async (from, to) => {
        const field = [...page.document.querySelectorAll("input")].find((i) => i.value === from)!;
        const props = Object.entries(field).find(([key]) => key.startsWith("__reactProps$"))![1];
        await page.act(() => (props as InputProps).onChange({ target: { value: to } }));
      });
    });
  } finally {
    globalThis.fetch = real;
  }
  return { account, calls };
}

const press = async (page: DomPage, text: string) => {
  const buttons = [...page.document.querySelectorAll("button")];
  const button = buttons.find((b) => b.textContent?.trim() === text)!;
  await page.act(async () => {
    button.click();
    await new Promise((done) => setImmediate(done));
  });
};

test("saving one field leaves what another device changed in the meantime", async () => {
  const elsewhere = { description: "new words", private: true, friendsVisibility: "only_me" };
  const { account, calls } = await editing(elsewhere, async (page, type) => {
    await type("old slogan", "new slogan");
    await press(page, "Save");
  });
  assert.deepEqual(account, { ...OPENED, ...elsewhere, slogan: "new slogan" });
  assert.deepEqual(calls.saved, [account]);
  assert.equal(calls.closed, 1);
});

test("a field that was emptied is emptied in the account", async () => {
  const { account } = await editing({}, async (page, type) => {
    await type("old slogan", "");
    await press(page, "Save");
  });
  assert.equal(account.slogan, "");
});

test("going on to arrange the cards sends nothing when nothing was changed", async () => {
  const elsewhere = { description: "new words" };
  const { account, calls } = await editing(elsewhere, async (page) => {
    await press(page, "Look");
    await press(page, "Arrange");
  });
  assert.deepEqual(account, { ...OPENED, ...elsewhere });
  assert.deepEqual([calls.patches, calls.arranged, calls.closed], [0, 1, 0]);
});
