import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// Messages minimizes while a video plays, unless the video carries the mark of
// src/lib/ambient-video.ts. The mark is opt-in, so a background video added without it would
// close Messages again. This reads the source on purpose: the rule is about every file that
// holds a video, which no single import can show.
//
// What it sees: a JSX <video>, createElement("video"), createElement(tag) in a file that names
// the "video" tag, and markup written as text. A JSX video is judged one by one: it carries
// {...ambientVideoProps}. A video made any other way is judged by its file: the file calls
// markAmbientVideo. What it cannot see: a video a library or a theme's own code builds, and a
// tag name that reaches createElement from another file.

const SRC = new URL("../src/", import.meta.url);

// Players: Messages makes room while one of them plays.
const PLAYERS = new Set([
  "lib/player/html5/bridge.ts",
  "lib/music/video-host.ts",
  "lib/social/bbcode.ts",
  "views/pip.tsx",
  "views/multiview/multi-player.tsx",
  "views/detail/native-trailer-player.tsx",
  "views/big-picture/bp-trailer.tsx",
  "views/games/game-trailer.tsx",
  "views/games/game-overwatch-companion.tsx",
]);

// Files that only show a video built somewhere else: the file named beside each marks it.
const MARKED_ELSEWHERE: Record<string, string> = {
  "views/games/game-publisher-about.tsx": "lib/games/publisher-html.ts",
};

type Found = { video: boolean; unmarked: boolean; marks: boolean };

function isCreateElement(node: ts.CallExpression): boolean {
  const callee = node.expression;
  const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
  return ts.isIdentifier(name) && name.text === "createElement" && node.arguments.length > 0;
}

function read(file: string): Found {
  const text = readFileSync(new URL(file, SRC), "utf8");
  if (!text.includes("video")) return { video: false, unmarked: false, marks: false };
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    false,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  let jsx = 0;
  let jsxMarked = 0;
  let made = false;
  let madeFromName = false;
  let namesTag = false;
  let callsMark = false;
  const imported = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      ts.isIdentifier(node.tagName) &&
      node.tagName.text === "video"
    ) {
      jsx += 1;
      const marked = node.attributes.properties.some(
        (attribute) =>
          ts.isJsxSpreadAttribute(attribute) &&
          ts.isIdentifier(attribute.expression) &&
          attribute.expression.text === "ambientVideoProps",
      );
      if (marked) jsxMarked += 1;
    } else if (ts.isCallExpression(node) && isCreateElement(node)) {
      const tag = node.arguments[0];
      if (!ts.isStringLiteralLike(tag)) madeFromName = true;
      else if (tag.text === "video") made = true;
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "markAmbientVideo"
    ) {
      callsMark = true;
    }
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "@/lib/ambient-video" &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings)
    ) {
      for (const element of node.importClause.namedBindings.elements) {
        if (!element.propertyName) imported.add(element.name.text);
      }
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) {
      // Markup written as text, or looked for in text.
      if (node.text.includes("<video")) made = true;
      if (node.text === "video") namesTag = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  made ||= madeFromName && namesTag;
  // Only the real mark counts, not something else of the same name.
  if (!imported.has("ambientVideoProps")) jsxMarked = 0;
  callsMark &&= imported.has("markAmbientVideo");
  return {
    video: jsx > 0 || made,
    unmarked: jsxMarked < jsx || (made && !callsMark),
    marks: jsxMarked > 0 || callsMark,
  };
}

const FILES = new Map(
  (readdirSync(SRC, { recursive: true }) as string[])
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith(".d.ts"))
    .map((file) => [file, read(file)] as const),
);
const WITH_VIDEO = [...FILES].filter(([, found]) => found.video).map(([file]) => file);

test("every video in the app is marked as background video or listed as a player", () => {
  const unsorted = WITH_VIDEO.filter((file) => {
    if (PLAYERS.has(file)) return false;
    const marker = FILES.get(MARKED_ELSEWHERE[file] ?? file);
    return !marker?.video || marker.unmarked;
  });
  assert.deepEqual(
    unsorted,
    [],
    "These files hold a video that is neither. Background video (decoration, a preview, a clip " +
      "that plays by itself) gets ambientVideoProps or markAmbientVideo from " +
      "@/lib/ambient-video, so that it does not minimize Messages. A player goes on PLAYERS here.",
  );
});

test("the lists of this test name only files that still hold a video", () => {
  for (const file of [...PLAYERS, ...Object.keys(MARKED_ELSEWHERE)]) {
    assert.ok(WITH_VIDEO.includes(file), `${file} holds no video any more: take it off the list`);
  }
  for (const file of PLAYERS) {
    assert.ok(
      !FILES.get(file)!.marks,
      `${file} is listed as a player and marks a video: give the background video its own file`,
    );
  }
});
