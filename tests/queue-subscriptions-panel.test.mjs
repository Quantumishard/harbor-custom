import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
test("subscription manager keeps titles visible and bulk removal applies only to filtered selections", async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let items = [
    {
      id: "a",
      meta: { id: "a", name: "The Lord of the Rings: The Rings of Power", releaseInfo: "2022–" },
    },
    { id: "b", meta: { id: "b", name: "قصة مسلسل طويل بالعربية 😭" } },
    { id: "c", meta: { id: "c", name: "The Last of Us" } },
  ];
  let removed = [];
  const deps = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/i18n": {
      useT:
        () =>
        (text, values = {}) =>
          Object.entries(values).reduce(
            (out, [key, value]) => out.replaceAll("{" + key + "}", String(value)),
            text,
          ),
    },
    "@/lib/queue": {
      useQueueSubscriptions: () => items,
      queueScope: () => "profile-a",
      removeQueueSubscriptions: (ids) => {
        removed = ids;
        items = items.filter((item) => !ids.includes(item.id));
      },
    },
    "@/components/poster": {
      Poster: () => React.createElement("div", { className: "w-full", "data-poster": "" }),
    },
    "lucide-react": { X: () => null },
  };
  const output = ts.transpileModule(
    readFileSync(
      new URL("../src/components/queue-basket/queue-subscriptions-panel.tsx", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, api);
  const root = createRoot(document.getElementById("root"));
  const render = () =>
    React.act(() => root.render(React.createElement(api.QueueSubscriptionsPanel)));
  try {
    await render();
    assert.match(document.body.textContent, /The Lord of the Rings: The Rings of Power/);
    assert.match(document.body.textContent, /قصة مسلسل طويل بالعربية/);
    assert.equal(document.querySelectorAll("li").length, 3);
    const input = document.querySelector("input[type=search]");
    await React.act(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(
        input,
        "The",
      );
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    // React's delegated input event is tested through its actual handler in this non-browser fixture.
    const props = input[Object.keys(input).find((key) => key.startsWith("__reactProps$"))];
    await React.act(() => props.onChange({ target: { value: "The" } }));
    assert.equal(document.querySelectorAll("li").length, 2);
    const buttons = [...document.querySelectorAll("button")];
    await React.act(() =>
      buttons.find((button) => button.textContent === "Select visible").click(),
    );
    await React.act(() =>
      buttons.find((button) => button.textContent.startsWith("Remove selected")).click(),
    );
    await render();
    assert.deepEqual(removed, ["a", "c"]);
    assert.equal(items.length, 1);
    assert.equal(items[0].id, "b");
    assert.match(document.body.textContent, /No matching shows/);
    await React.act(() => document.querySelectorAll("button")[2].click());
    await render();
    assert.deepEqual(removed, ["b"], "Remove all includes subscriptions hidden by the search");
    assert.equal(items.length, 0);
    assert.ok(
      [...document.querySelectorAll("button")].find((button) => button.textContent === "Remove all")
        .disabled,
    );
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
  }
});
