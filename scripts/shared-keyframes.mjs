import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";

const ENTRY = "/src/index.css";

function cssFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(path);
    return entry.name.endsWith(".css") ? [path.replaceAll("\\", "/")] : [];
  });
}

function keyframes(root) {
  const rules = [];
  root.walkAtRules("keyframes", (rule) => void rules.push(rule));
  return rules;
}

/**
 * The animations every page's stylesheet can leave to the first one: all but those whose name
 * is used for different animations, where the page that loads last has to win.
 */
export function collectKeyframes(sheets) {
  const found = new Map();
  for (const css of sheets) {
    for (const rule of keyframes(postcss.parse(css))) {
      // One in a media query is indented further, which is no difference.
      const text = rule.toString().replaceAll(/\s+/g, " ");
      const same = found.get(rule.params);
      if (same === undefined) found.set(rule.params, text);
      else if (same !== text) found.set(rule.params, null);
    }
  }
  return new Map([...found].filter(([, text]) => text !== null));
}

export function withoutKeyframes(css, shared) {
  const root = postcss.parse(css);
  const moved = keyframes(root).filter((rule) => shared.has(rule.params));
  for (const rule of moved) {
    const group = rule.parent;
    rule.remove();
    if (group.type === "atrule" && !group.nodes.length) group.remove();
  }
  return moved.length ? root.toString() : null;
}

/**
 * Chromium restyles the whole document whenever a stylesheet with @keyframes is added, so a
 * page that brings its own stalls the first time it opens. This puts them all in the first one.
 */
export function sharedKeyframes() {
  let shared = new Map();
  return {
    name: "harbor-shared-keyframes",
    apply: "build",
    enforce: "pre",
    configResolved(config) {
      const files = cssFiles(join(config.root, "src"));
      const first = files.filter((file) => file.endsWith(ENTRY));
      const rest = files.filter((file) => !file.endsWith(ENTRY));
      const read = (file) => readFileSync(file, "utf8");
      const own = new Set(
        first.flatMap((file) => keyframes(postcss.parse(read(file))).map((r) => r.params)),
      );
      shared = collectKeyframes(rest.map(read));
      for (const name of own) shared.delete(name);
    },
    transform(css, id) {
      if (id.endsWith(ENTRY))
        return { code: css + "\n" + [...shared.values()].join("\n"), map: null };
      if (!/\/src\/.*\.css$/.test(id)) return null;
      const code = withoutKeyframes(css, shared);
      return code === null ? null : { code, map: null };
    },
  };
}
