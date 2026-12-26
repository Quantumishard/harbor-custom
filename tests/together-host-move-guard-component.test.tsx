import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import * as hostMove from "../src/lib/together/host-move.ts";
import { playbackKey } from "../src/lib/together/client.ts";

const mounted: Array<() => void> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!();
  hostMove.setHostMove("idle");
});

const oldPlayer = { meta: { id: "tt1" }, episode: { season: 1, episode: 4 }, url: "a" };
const nextPlayer = { meta: { id: "tt1" }, episode: { season: 1, episode: 5 }, url: "b" };

function setup() {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://fixture.invalid" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let view: { picker: unknown; player: unknown } = { picker: null, player: oldPlayer };
  const published: unknown[] = [];
  let leaving = 0;
  const together = {
    snapshot: { state: "joined", hostClientId: "me" },
    clientId: "me",
    publishState: (s: unknown) => published.push(s),
    notifyHostLeaving: () => {
      leaving++;
    },
    clearInvite: () => {},
  };
  const deps: Record<string, unknown> = {
    react: React,
    "@/lib/together/host-move": hostMove,
    "@/lib/together/client": { playbackKey },
    "@/lib/together/provider": { useTogether: () => together },
    "@/lib/view": { useView: () => view },
  };
  const output = ts.transpileModule(
    readFileSync(
      new URL("../src/components/together-host-move-guard.tsx", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const module = { exports: {} as any };
  new Function("require", "module", "exports", output)(
    (name: string) => {
      assert.ok(name in deps, `unexpected dependency ${name}`);
      return deps[name];
    },
    module,
    module.exports,
  );
  const Guard = module.exports.TogetherHostMoveGuard;
  const root = createRoot(dom.window.document.getElementById("root")!);
  const render = () => act(() => root.render(React.createElement(Guard)));
  render();
  mounted.push(() => act(() => root.unmount()));
  return {
    show(next: { picker: unknown; player: unknown }) {
      view = next;
      render();
    },
    published,
    leaving: () => leaving,
  };
}

function armFromEndScreen() {
  act(() => hostMove.setHostMove("armed", playbackKey(oldPlayer.meta.id, oldPlayer.episode)));
}

test("a move armed while the old player is still open waits for the picker; Back tells the room", () => {
  const ui = setup();
  armFromEndScreen();
  assert.equal(hostMove.getHostMove(), "armed", "the closing player is not the next title");

  ui.show({ picker: null, player: null });
  assert.equal(hostMove.getHostMove(), "armed");

  ui.show({ picker: { meta: { id: "tt1" } }, player: null });
  assert.equal(hostMove.getHostMove(), "picking");
  assert.equal(ui.leaving(), 0);

  ui.show({ picker: null, player: null });
  assert.equal(hostMove.getHostMove(), "idle");
  assert.equal(ui.leaving(), 1, "backing out of the picker sends host-leaving");
  assert.deepEqual(ui.published, [
    {
      mediaId: null,
      mediaTitle: null,
      episode: null,
      posterUrl: null,
      positionSeconds: 0,
      playing: false,
    },
  ]);
});

test("reaching the next title's player ends the move without a teardown", () => {
  const ui = setup();
  armFromEndScreen();
  ui.show({ picker: null, player: null });
  ui.show({ picker: { meta: { id: "tt1" } }, player: null });
  ui.show({ picker: null, player: nextPlayer });
  assert.equal(hostMove.getHostMove(), "idle");
  assert.equal(ui.leaving(), 0);
  assert.deepEqual(ui.published, []);
});
