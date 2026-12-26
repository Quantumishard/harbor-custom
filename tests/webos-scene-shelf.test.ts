import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { observeSceneShelf, currentLead } from "../src/views/big-picture/bp-scene-shelf.ts";
import type { BpRowLead } from "../src/views/big-picture/bp-row-header.tsx";

function fixture() {
  const { window } = new JSDOM(
    '<div data-bp-row><div><button id="scene"></button></div><div><button data-bp-row-see-all></button></div></div>',
  );
  const host = window.document.getElementById("scene")!;
  const row = host.closest<HTMLElement>("[data-bp-row]")!;
  const button = row.querySelector<HTMLButtonElement>("[data-bp-row-see-all]")!;
  const opened: string[] = [];
  const leads = new Map<string, BpRowLead>();
  for (const key of ["a", "b", "c"])
    leads.set(key, {
      rowKey: key,
      title: key.toUpperCase(),
      action: "action",
      open: () => opened.push(key),
    });
  leads.set("other", { rowKey: "other", title: "D", action: "different", tab: "shows" });
  const updates: string[] = [];
  const stop = observeSceneShelf(host, "a", "a", (key) => updates.push(key), leads);
  function move(key: string) {
    host.dataset.sceneShelf = key;
    host.dispatchEvent(new window.Event("harbor:scene-shelf"));
  }
  return { host, button, row, move, leads, opened, updates, stop };
}

test("same-action glides update the active row and link without scheduling a React render", () => {
  const { host, button, row, move, leads, opened, updates, stop } = fixture();
  for (const key of ["b", "c", "b"]) {
    move(key);
    assert.equal(row.dataset.bpRowKey, key);
    assert.equal(button.dataset.bpRestoreKey, "bp-lead:see-all:" + key);
    assert.equal(button.getAttribute("aria-label"), key.toUpperCase() + ", action");
    currentLead(host, "a", leads)?.open?.();
  }
  assert.deepEqual(opened, ["b", "c", "b"]);
  assert.deepEqual(updates, []);
  stop();
  move("other");
  assert.deepEqual(updates, []);
});

test("visual changes still render and a quick reversal cancels an obsolete destination", () => {
  const { move, updates, stop } = fixture();
  move("other");
  move("b");
  move("missing");
  assert.deepEqual(updates, ["other", "a", "missing"]);
  stop();
});

test("shelf consumers that depend on each key still receive every change", () => {
  const { host, move, updates, stop } = fixture();
  stop();
  const disconnect = observeSceneShelf(host, "a", "a", (key) => updates.push(key));
  move("b");
  move("c");
  move("b");
  assert.deepEqual(updates, ["b", "c", "b"]);
  disconnect();
});
