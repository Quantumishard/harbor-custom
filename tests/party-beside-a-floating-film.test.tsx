import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement, Fragment } from "react";
import * as dockedNavigation from "../src/lib/player/docked-navigation.ts";

const FILMS = {
  "no film": [null, true],
  "a film in Harbor": [{ url: "film" }, false],
  "a film in its own window": [{ url: "film", pipDocked: true }, true],
} as const;

for (const [name, [player, isShown]] of Object.entries(FILMS)) {
  test(`with ${name} the page ${isShown ? "shows" : "leaves out"} what the watch party sends`, () =>
    withDomPage(async ({ document, render }) => {
      const party = {
        chat: [] as object[],
        modalOpen: false,
        clientId: "me",
        snapshot: { state: "joined", participants: [] },
        incomingSummon: null as object | null,
        dismissSummon() {},
      };
      const known = {
        "@/lib/i18n": { useT: () => (words: string) => words },
        "@/lib/player/docked-navigation": dockedNavigation,
        "@/lib/together/provider": { useTogether: () => party },
        "@/lib/together/use-self-identity": { useSelfIdentity: () => ({}) },
        "@/lib/view": { useView: () => ({ player }) },
        "lucide-react": { ArrowRight: () => null, X: () => null },
        "./together-modal/avatar": { Avatar: () => null },
      };
      const { TogetherChatToast } = evaluateModule("src/components/together-chat-toast.tsx", known);
      const { TogetherSummonToast } = evaluateModule(
        "src/components/together-summon-toast.tsx",
        known,
      );
      const draw = () =>
        render(
          createElement(
            Fragment,
            null,
            createElement(TogetherChatToast),
            createElement(TogetherSummonToast),
          ),
        );
      await draw();
      party.chat = [{ from: "ben", name: "Ben", text: "Are you there", at: Date.now() + 1_000 }];
      party.incomingSummon = { from: "ben", name: "Ben", target: { mediaTitle: "Dune" }, at: 1 };
      await draw();
      const shown = document.body.textContent!;
      assert.deepEqual(
        [shown.includes("Are you there"), shown.includes("Dune")],
        [isShown, isShown],
      );
    }));
}
