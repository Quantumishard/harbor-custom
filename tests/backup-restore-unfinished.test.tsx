import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, test } from "node:test";
import { JSDOM, VirtualConsole } from "jsdom";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import "./_indexeddb-stub.ts";

// A restore writes into the storage of the running Harbor, whose open pages still hold what was
// there before and write it back with the next change. So it has to start again, also after a
// restore that did not finish, and say so afterwards.

let reloads = 0;
const page = new VirtualConsole();
// jsdom cannot load a page again and says so each time it is asked to.
page.on("jsdomError", (error: Error) => {
  if (/navigation/.test(error.message)) reloads += 1;
});
const dom = new JSDOM('<div id="root"></div>', {
  url: "http://localhost/",
  virtualConsole: page,
  pretendToBeVisual: true,
});
for (const name of [
  "window",
  "document",
  "localStorage",
  "sessionStorage",
  "HTMLElement",
  "Element",
  "Node",
  "File",
  "FileReader",
  "MutationObserver",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
])
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value:
      name === "window" ? dom.window : (dom.window as unknown as Record<string, unknown>)[name],
  });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let refused = "";
const setItem = dom.window.Storage.prototype.setItem;
dom.window.Storage.prototype.setItem = function (key: string, value: string) {
  if (key === refused) throw new DOMException("full", "QuotaExceededError");
  setItem.call(this, key, value);
};

// The icons are collected by Vite.
const icons = registerHooks({
  load: (url, context, next) =>
    url.endsWith("/settings/set-icon.tsx")
      ? {
          format: "module",
          shortCircuit: true,
          source:
            "export const SetIcon = () => null; export const setIconComponent = () => SetIcon;",
        }
      : next(url, context),
});
const { BackupRow } = await import("../src/views/settings/backup-row.tsx");
icons.deregister();
const notice = await import("../src/components/unfinished-restore-notice.tsx").catch(() => null);

const QUEUE = "harbor.queue.v1";
const LISTS = "harbor.customlists.v1";
const FILE = JSON.stringify({
  format: "harbor-backup",
  version: 1,
  app: "1",
  exportedAt: "2026-01-01T00:00:00.000Z",
  sections: ["library"],
  data: { [QUEUE]: '["restored"]', [LISTS]: '["restored"]' },
});

let root: Root | null = null;
const show = async (element: ReactElement) => {
  root = createRoot(document.getElementById("root")!);
  await act(async () => root!.render(element));
};
const close = async () => {
  await act(async () => root?.unmount());
  root = null;
};
const settle = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i += 1)
    await act(async () => new Promise((resolve) => setImmediate(resolve)));
};
const buttons = (within: ParentNode = document) => [...within.querySelectorAll("button")];

/** Picks the file and says yes, as somebody does it. */
async function restore(file = FILE, tick = false) {
  await show(<BackupRow />);
  const before = buttons().length;
  const input = document.querySelector("input[type=file]")!;
  Object.defineProperty(input, "files", {
    value: [new dom.window.File([file], "mine.harbx", { type: "application/json" })],
  });
  await act(async () => input.dispatchEvent(new dom.window.Event("change", { bubbles: true })));
  await settle(() => buttons().length > before);
  const boxes = [...document.querySelectorAll<HTMLInputElement>("[role=dialog] [type=checkbox]")];
  if (tick) await act(async () => boxes[0].click());
  await act(async () => buttons().at(-1)!.click());
  await settle(() => reloads > 0);
  return boxes.length;
}
/** Harbor after it started again. */
const told = async () => {
  const Notice = notice?.UnfinishedRestoreNotice;
  if (!Notice) return false;
  await show(<Notice />);
  return document.querySelector("[role=dialog]") !== null;
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  reloads = 0;
  refused = "";
});
afterEach(close);

test("a restore that did not finish starts Harbor again and says it once after that", async () => {
  localStorage.setItem(QUEUE, '["mine"]');
  refused = QUEUE;
  await restore();
  assert.equal(localStorage.getItem(LISTS), '["restored"]', "the rest is restored");
  assert.equal(reloads, 1);
  await close();
  assert.equal(await told(), true);
  await act(async () => buttons().at(-1)!.click());
  assert.equal(document.querySelector("[role=dialog]") === null, true, "it can be closed");
  await close();
  assert.equal(await told(), false, "not again at a later start");
});

test("a restore that worked starts Harbor again and says nothing", async () => {
  await restore();
  assert.equal(localStorage.getItem(QUEUE), '["restored"]');
  assert.equal(reloads, 1);
  await close();
  assert.equal(await told(), false);
});

test("a backup with a script in its settings asks before it lets the script in", async () => {
  const settings = JSON.stringify({ uiLanguage: "en", customJs: "theirs()" });
  const file = JSON.stringify({
    ...JSON.parse(FILE),
    sections: ["settings"],
    data: { "harbor.settings": settings, "harbor.settings.shared": settings },
  });
  const script = () => JSON.parse(localStorage.getItem("harbor.settings") ?? "{}").customJs;
  assert.equal(await restore(), 0, "nothing to ask about");
  await close();
  assert.equal(await restore(file), 1);
  assert.equal(script(), "");
  await close();
  await restore(file, true);
  assert.equal(script(), "theirs()");
});
