import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { SHOWN_EVENT } from "../src/lib/boot-splash/shown.ts";

// Where the launch animation is wired into the app. These read the source on purpose:
// main.tsx mounts the whole app when it is imported and App.tsx renders all of it, so neither can
// run in a test (their other tests read the source too). The checks walk the TypeScript syntax
// tree rather than match text, and the Rust side is checked against the event name shown.ts uses.

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

function parse(file: string) {
  return ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function descendants(node: ts.Node): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (child: ts.Node) => {
    found.push(child);
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(node, visit);
  return found;
}

function ancestors(node: ts.Node): ts.Node[] {
  const found: ts.Node[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) found.push(parent);
  return found;
}

// Calls of a function by its name, also as a member (`window.setTimeout`).
function callsTo(node: ts.Node, name: string): ts.CallExpression[] {
  return descendants(node).filter(
    (child): child is ts.CallExpression =>
      ts.isCallExpression(child) &&
      (ts.isIdentifier(child.expression)
        ? child.expression.text === name
        : ts.isPropertyAccessExpression(child.expression) && child.expression.name.text === name),
  );
}

function functionNamed(source: ts.SourceFile, name: string): ts.FunctionDeclaration {
  const found = source.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  assert.ok(found, `function ${name}`);
  return found;
}

function properties(node: ts.Expression | undefined): Map<string, ts.Node> {
  assert.ok(node && ts.isObjectLiteralExpression(node), "an object of options");
  return new Map(node.properties.map((property) => [property.name!.getText(), property]));
}

function initializer(property: ts.Node | undefined): ts.Node | undefined {
  if (!property) return undefined;
  if (ts.isPropertyAssignment(property)) return property.initializer;
  if (ts.isShorthandPropertyAssignment(property)) return property.name;
  return undefined;
}

function mentions(node: ts.Node | undefined, text: string): boolean {
  if (!node) return false;
  return node.getText() === text || descendants(node).some((child) => child.getText() === text);
}

// The innermost `useEffect(..., [deps])` around a node, with the text of each dependency.
function enclosingEffectDeps(node: ts.Node): string[] {
  const effect = ancestors(node).find(
    (parent): parent is ts.CallExpression =>
      ts.isCallExpression(parent) &&
      ts.isIdentifier(parent.expression) &&
      parent.expression.text === "useEffect",
  );
  assert.ok(effect, "inside a useEffect");
  const deps = effect.arguments[1];
  assert.ok(deps && ts.isArrayLiteralExpression(deps), "with a list of dependencies");
  return deps.elements.map((element) => element.getText());
}

test("main.tsx hands the splash over when Home is ready, instead of ending it itself", () => {
  const root = functionNamed(parse("src/main.tsx"), "MainRoot");
  const handOffs = callsTo(root, "handOffSplash");
  assert.ok(handOffs.length > 0, "MainRoot hands the splash over");
  for (const call of handOffs) {
    const options = properties(call.arguments[0]);
    const handle = initializer(options.get("handle"));
    assert.ok(
      handle && ts.isCallExpression(handle) && handle.expression.getText() === "getBootSplash",
      "the handle is the running splash's",
    );
    // Today's way out, for when no animation runs: passed on, not called here.
    assert.equal(initializer(options.get("revealRoot"))?.getText(), "revealRoot");
    assert.equal(initializer(options.get("dismissBootSplash"))?.getText(), "dismissBootSplash");
    const removed = initializer(options.get("markRemoved"));
    assert.ok(mentions(removed, '"splash.removed"'), "markRemoved marks splash.removed");
    // The trace is finished at the dock's end, so the saved copy holds the dock's outcome, and
    // the finished splash is let go.
    const finish = initializer(options.get("finishTrace"));
    assert.equal(callsTo(finish!, "startupFinish").length, 1, "finishTrace ends the trace");
    assert.equal(callsTo(removed!, "startupFinish").length, 0, "and only finishTrace does");
    const freed = callsTo(finish!, "setBootSplash");
    assert.equal(freed.length, 1, "the handle is dropped");
    assert.equal(freed[0].arguments[0]?.getText(), "null");
    assert.equal(initializer(options.get("mark"))?.getText(), "startupMarkOnce");
    // The next start's colors are read from what Home paints, once it is ready.
    assert.equal(initializer(options.get("rememberColors"))?.getText(), "rememberHomeColors");
  }
  const webOs = descendants(root).find(
    (node): node is ts.IfStatement =>
      ts.isIfStatement(node) && node.expression.getText() === "isWebOsTv()",
  );
  assert.ok(webOs);
  assert.equal(callsTo(root, "revealRoot").length, 1);
  assert.equal(callsTo(webOs.thenStatement, "revealRoot").length, 1);
  const [wait] = callsTo(webOs.thenStatement, "waitForWebOsHome");
  // The logo flies into Big Picture's own, or today's fade runs when it cannot.
  assert.equal(wait.arguments[0].getText(), "() => leaveWebOsSplash(dismissBootSplash)");
  assert.ok(wait.parent.getText().startsWith("stopWaiting = "));
  assert.ok(descendants(webOs.thenStatement).some(ts.isReturnStatement));
  const [stop] = callsTo(root, "stopWaiting");
  assert.ok(ancestors(stop).some(ts.isReturnStatement));
  assert.equal(callsTo(root, "dismissBootSplash").length, 0, "nor fades the splash itself");
});

test("App saves the boot hints the splash reads before settings load", () => {
  const app = parse("src/App.tsx");
  const calls = callsTo(app, "updateBootHints");
  assert.equal(calls.length, 1, "one writer");
  const options = properties(calls[0].arguments[0]);
  assert.equal(initializer(options.get("uiScale"))?.getText(), "settings.uiScale");
  // The hint is App's own autostart rule, asked as at launch with the same inputs.
  const hint = initializer(options.get("bigPicture"));
  assert.ok(hint && ts.isCallExpression(hint), "a call");
  assert.equal(hint.expression.getText(), "shouldAutoStartBigPicture");
  const launch = callsTo(app, "shouldAutoStartBigPicture").filter(
    (call) =>
      call !== hint &&
      ancestors(call).some(
        (node) => ts.isCallExpression(node) && node.expression.getText() === "useEffect",
      ),
  );
  assert.equal(launch.length, 1, "App's own autostart");
  const asked = properties(hint.arguments[0]);
  const real = properties(launch[0].arguments[0]);
  assert.equal(initializer(asked.get("alreadyBooted"))?.getText(), "false", "as at launch");
  for (const input of ["autoStart", "kidProfileActive"]) {
    assert.ok(initializer(real.get(input)), input);
    assert.equal(
      initializer(asked.get(input))?.getText(),
      initializer(real.get(input))?.getText(),
      input,
    );
  }
  const deps = enclosingEffectDeps(calls[0]);
  for (const dep of ["settings.uiScale", "settings.bigPictureAutoStart", "kid"]) {
    assert.ok(deps.includes(dep), `saved again when ${dep} changes`);
  }
});

test("the element Home paints in, which carries Kids mode, is the one the splash's colors come from", () => {
  // rememberHomeColors reads [data-harbor-shell]: Kids mode repaints Home there (index.css).
  const app = parse("src/App.tsx");
  const attributes = descendants(app).filter(ts.isJsxAttribute);
  const kids = attributes.filter((attribute) => attribute.name.getText() === "data-kids");
  assert.equal(kids.length, 1, "one element carries Kids mode");
  const own = (kids[0].parent as ts.JsxAttributes).properties.map((p) => p.name?.getText());
  assert.ok(own.includes("data-harbor-shell"), "and it is the shell");
  assert.equal(
    attributes.filter((attribute) => attribute.name.getText() === "data-harbor-shell").length,
    1,
    "the only one",
  );
});

function between(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  assert.ok(from >= 0, `found ${start}`);
  const to = text.indexOf(end, from + start.length);
  assert.ok(to > from, `found ${end} after ${start}`);
  return text.slice(from, to);
}

test("the native side announces the window on screen with the event the splash waits for", () => {
  const rust = read("src-tauri/src/lib.rs");
  // Addressed to the main window, as other main-only events are (fullscreen.rs). PiP, the DJ deck,
  // captions and the HDR overlay take today's splash and never listen for it.
  const emit = `.emit_to("main", ${JSON.stringify(SHOWN_EVENT)}`;
  for (const [where, block] of [
    ["at page load", between(rust, ".on_page_load(", ".setup(")],
    ["by the failsafe", between(rust, "fn install_reveal_failsafe", "\n}\n")],
  ] as const) {
    const at = block.indexOf(emit);
    assert.ok(at >= 0, `the window shown ${where} emits ${SHOWN_EVENT}`);
    const shown = block.indexOf(".show()");
    assert.ok(shown >= 0 && shown < at, `${where}: the event comes after the window is shown`);
    const marked = block.indexOf("startup_trace::mark_window_shown()");
    assert.ok(marked >= 0 && marked < at, `${where}: the shown time is recorded first`);
  }
  // Every webview's page load comes through on_page_load: only the main window's is announced.
  const load = between(rust, ".on_page_load(", ".setup(");
  const main = load.indexOf('if webview.label() == "main"');
  assert.ok(main >= 0, "a check for the main webview");
  const body = load.slice(main, load.indexOf("\n            }\n", main));
  assert.ok(body.includes(emit), "the event is sent inside the main webview's block");
  assert.equal(load.split(emit).length, 2, "and nowhere else at page load");
  assert.equal(
    rust.split(`.emit(${JSON.stringify(SHOWN_EVENT)}`).length,
    1,
    "never as a plain emit",
  );
});
