import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { navigateUnderPreview, previewPageStack } from "../src/lib/player/docked-navigation.ts";

const source = ts.createSourceFile(
  "view.tsx",
  readFileSync(new URL("../src/lib/view.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.ESNext,
  true,
  ts.ScriptKind.TSX,
);

function declaration(name: string): string {
  let text = "";
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) text = node.getText(source);
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) {
      text = `const ${node.getText(source)};`;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(text, `Missing view declaration: ${name}`);
  return text;
}

function fixture(initial: any[], transition?: (render: () => void) => void) {
  const stackRef = { current: initial };
  const forwardStackRef = { current: [] as any[] };
  const scrollMem = { current: new Map([["meta:movie", { fallback: 420 }]]) };
  const rowScrollMem = { current: new Map([["home:popular", 560]]) };
  const names = [
    "STACK_MAX",
    "KEEP_ROW_PLACES",
    "frameKey",
    "rowsNamedAfter",
    "places",
    "returnTo",
    "beginAtTop",
    "saveScrollBeforeNavigation",
    "pushFrame",
    "pop",
    "goForward",
    "clearForwardStack",
    "setNavStack",
    "setView",
  ];
  const code = ts.transpileModule(names.map(declaration).join("\n"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const scope = {
    stackRef,
    forwardStackRef,
    scrollMem,
    rowScrollMem,
    scrollSavers: { current: new Set<(mode: string) => void>() },
    navigateUnderPreview,
    previewPageStack,
    useCallback: (fn: any) => fn,
    useRef: (current: any) => ({ current }),
    isWebOsTv: () => !!transition,
    isTvBuild: () => !!transition,
    startTransition: transition,
    consumeBack: () => false,
    setStack: (value: any) => {
      stackRef.current = typeof value === "function" ? value(stackRef.current) : value;
    },
    setForwardStack: (value: any[]) => {
      forwardStackRef.current = value;
    },
    setHomeResetTick: () => {},
    window: { dispatchEvent() {}, requestAnimationFrame() {}, setTimeout() {} },
    CustomEvent: class {
      constructor(_name: string, _options: unknown) {}
    },
  };
  const nav = new Function(...Object.keys(scope), `${code}\nreturn {setView, pop, goForward};`)(
    ...Object.values(scope),
  );
  return {
    ...nav,
    savers: scope.scrollSavers.current,
    stackRef,
    scrollMem,
    rowScrollMem,
    forwardStackRef,
  };
}

test("Downloads returns to the previous detail with its page and row scroll memories intact", () => {
  const previous = [{ kind: "home" }, { kind: "meta", meta: { id: "movie" } }];
  const h = fixture(previous);
  h.setView("downloads");
  assert.deepEqual(h.stackRef.current, [...previous, { kind: "downloads" }]);
  assert.equal(h.scrollMem.current.get("meta:movie")?.fallback, 420);
  assert.equal(h.rowScrollMem.current.get("home:popular"), 560);
  h.pop();
  assert.deepEqual(h.stackRef.current, previous);
  h.goForward();
  assert.equal(h.stackRef.current.at(-1).kind, "downloads");
});

test("reselecting Downloads does not stack duplicate pages", () => {
  const h = fixture([{ kind: "home" }]);
  h.setView("downloads");
  h.setView("downloads");
  h.pop();
  assert.deepEqual(h.stackRef.current, [{ kind: "home" }]);
});

test("opening and leaving Downloads keeps a docked sports player mounted", () => {
  const dock = { kind: "player", src: { sportsDocked: true, url: "fixture-stream" } };
  const h = fixture([{ kind: "sports" }, dock]);
  h.setView("downloads");
  assert.deepEqual(
    h.stackRef.current.map((f: any) => f.kind),
    ["sports", "downloads", "player"],
  );
  assert.equal(h.stackRef.current.at(-1), dock);
  h.pop();
  assert.deepEqual(h.stackRef.current, [{ kind: "sports" }, dock]);
});

test("leaving Downloads through primary navigation retains the existing root reset behavior", () => {
  const h = fixture([{ kind: "home" }, { kind: "downloads" }]);
  h.setView("movies");
  assert.deepEqual(h.stackRef.current, [{ kind: "movies" }]);
  assert.equal(h.scrollMem.current.size, 0);
  assert.equal(h.rowScrollMem.current.size, 0);
});

test("only root changes discard the outgoing position and keep the dock", () => {
  const dock = { kind: "player", src: { pipDocked: true } };
  const h = fixture([{ kind: "home" }, dock]);
  const modes: string[] = [];
  h.savers.add((mode: string) => modes.push(mode));
  h.setView("anime");
  assert.deepEqual(h.stackRef.current, [{ kind: "anime" }, dock]);
  assert.equal(h.scrollMem.current.size, 0);
  assert.equal(h.rowScrollMem.current.size, 0);
  for (const kind of ["settings", "devices", "downloads"]) {
    h.setView(kind);
    assert.equal(h.stackRef.current.at(-2).kind, kind);
    assert.equal(h.stackRef.current.at(-1), dock);
  }
  assert.deepEqual(modes, ["discard", "save", "save", "save"]);
});

test("webOS schedules root catalogs as transitions while Back destinations remain immediate", () => {
  const dock = { kind: "player", src: { sportsDocked: true } };
  const updates: string[] = [];
  let priority = "urgent";
  const h = fixture([{ kind: "home" }, dock], (run) => {
    priority = "transition";
    run();
    priority = "urgent";
  });
  h.savers.add((mode: string) => updates.push(priority + "/" + mode));
  h.setView("anime");
  h.setView("downloads");
  h.pop();
  assert.deepEqual(h.stackRef.current, [{ kind: "anime" }, dock]);
  h.setView("home");
  assert.deepEqual(h.stackRef.current, [{ kind: "home" }, dock]);
  assert.deepEqual(updates, [
    "transition/discard",
    "urgent/save",
    "urgent/save",
    "transition/discard",
  ]);
});
