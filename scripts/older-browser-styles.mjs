import selectorParser from "postcss-selector-parser";
import postcss from "postcss";
import oklab from "@csstools/postcss-oklab-function";
import cascadeLayers from "@csstools/postcss-cascade-layers";

const order = ["translate", "rotate", "scale"];
const identity = { translate: "translate(0)", rotate: "rotate(0deg)", scale: "scale(1)" };
const combined = order.map((name) => `var(--harbor-${name},${identity[name]})`).join(" ");

function asTransform({ prop, value }) {
  if (value === "none") return identity[prop];
  const parts = postcss.list.space(value);
  if (parts.length > (prop === "rotate" ? 1 : 2)) return null;
  return `${prop}(${parts.map((part) => (prop === "scale" ? scaleFactor(part) : part)).join(",")})`;
}

function scaleFactor(value) {
  return /^-?[\d.]+%$/.test(value) ? String(parseFloat(value) / 100) : value;
}

// webOS 22 drops individual transform properties. Preserve the generated
// selectors (including focus/hover variants), cascade order and media queries.
// Using a variable per component lets centering and focus zoom coexist.
function fallback(rule) {
  const out = rule.clone({ nodes: [] });
  let hasMotion = false;
  let important = false;
  for (const decl of rule.nodes) {
    if (decl.type !== "decl") continue;
    if (order.includes(decl.prop)) {
      const fn = asTransform(decl);
      if (!fn) continue;
      important ||= decl.important;
      hasMotion = true;
      out.append(decl.clone({ prop: "--harbor-" + decl.prop, value: fn }));
    } else if (decl.prop.startsWith("--tw-scale-") && decl.value.endsWith("%")) {
      out.append(decl.clone({ value: scaleFactor(decl.value) }));
    } else if (decl.prop === "transition-property") {
      const names = postcss.list.comma(decl.value);
      if (names.some((name) => order.includes(name)) && !names.includes("transform"))
        out.append(decl.clone({ value: names.concat("transform").join(",") }));
    }
  }
  if (hasMotion) {
    const transform = rule.nodes.find((d) => d.prop === "transform");
    const suffix = transform && transform.value !== "none" ? " " + transform.value : "";
    out.append({ prop: "transform", value: combined + suffix, important });
  }
  return out;
}

export function combineTransforms(root) {
  // Older Blink accepts any custom property, then drops the entire image
  // when Tailwind substitutes an unsupported interpolation space. Keep
  // the theme's stops, direction and selector precedence intact.
  root.walkDecls("--tw-gradient-position", (decl) => {
    const rule = decl.parent;
    const direction = decl.value.replace(/\s+in oklab$/, "");
    if (rule.type !== "rule" || direction === decl.value) return;
    const fallback = postcss.atRule({
      name: "supports",
      params: "not (background-image: linear-gradient(to right in oklab, red, blue))",
    });
    fallback.append(rule.clone({ nodes: [] }).append(decl.clone({ value: direction })));
    rule.after(fallback);
  });
  // Some rules leave the CSS minifier with only Safari's spelling. LG's
  // Blink recognizes only the unprefixed property, including on Search.
  root.walkDecls("-webkit-backdrop-filter", (decl) => {
    if (!decl.parent.nodes.some((other) => other.prop === "backdrop-filter"))
      decl.cloneAfter({ prop: "backdrop-filter" });
  });
  const legacy = postcss.atRule({ name: "supports", params: "not (translate: 0)" });
  // The components are local to each box, even inside a translated panel.
  for (const name of order) {
    const registration = postcss.atRule({ name: "property", params: "--harbor-" + name });
    registration.append(
      { prop: "syntax", value: '"*"' },
      { prop: "inherits", value: "false" },
      { prop: "initial-value", value: identity[name] },
    );
    legacy.append(registration);
  }
  function visit(parent, output) {
    for (const node of parent.nodes) {
      if (node.type === "rule") {
        const rule = fallback(node);
        if (rule.nodes.length) output.append(rule);
      } else if (node.type === "atrule" && node.nodes) {
        if (node.name.endsWith("keyframes")) {
          // Interpolate real transform functions, not discrete custom properties.
          const animation = node.clone();
          let changed = false;
          animation.walkRules((frame) => {
            const moves = order
              .map((prop) => frame.nodes.find((d) => d.prop === prop))
              .filter(Boolean);
            const functions = moves.map(asTransform);
            if (!moves.length || functions.includes(null)) return;
            const existing = frame.nodes.find((d) => d.prop === "transform");
            if (existing && existing.value !== "none") functions.push(existing.value);
            existing?.remove();
            for (const move of moves) move.remove();
            frame.append({ prop: "transform", value: functions.join(" ") });
            changed = true;
          });
          if (changed) output.append(animation);
        } else if (["media", "supports", "container", "layer"].includes(node.name)) {
          const group = node.clone({ nodes: [] });
          visit(node, group);
          if (group.nodes.length) output.append(group);
        }
      }
    }
  }
  visit(root, legacy);
  root.append(legacy);
}

// The 2022 browser discards the whole selector list if a single member
// contains :is() or :where(). Expand simple alternatives and Tailwind's
// ancestor states only. More general relational selectors need native CSS.
function alternatives(nodes, depth = 0) {
  if (depth > 12) return [];
  const i = nodes.findIndex((n) => n.type === "pseudo" && [":is", ":where"].includes(n.value));
  if (i === -1) {
    if (
      nodes.some(
        (n) => n.type === "pseudo" && [":has", ":dir", ":open", ":popover-open"].includes(n.value),
      )
    )
      return [];
    const text = nodes
      .map((n) => n.toString())
      .join("")
      .trim();
    return /:(?:is|where|has)\(/.test(text) ? [] : [text];
  }
  const result = [];
  const before = nodes.slice(0, i);
  const after = nodes.slice(i + 1);
  for (const option of nodes[i].nodes) {
    const choice = option.nodes;
    let merged;
    if (!choice.some((n) => n.type === "combinator")) {
      if (
        before.length &&
        before.at(-1).type !== "combinator" &&
        ["tag", "universal"].includes(choice[0]?.type)
      )
        continue;
      merged = [...before, ...choice, ...after];
    } else if (
      choice.at(-1)?.type === "universal" &&
      choice.at(-2)?.type === "combinator" &&
      before.length &&
      before.every((n) => n.type === "class")
    ) {
      merged = [...choice.slice(0, -1), ...before, ...after];
    } else continue;
    result.push(...alternatives(merged, depth + 1));
    if (result.length > 64) return [];
  }
  return result;
}

// A TV build only ever runs on one system. Blink 87 still tests the other
// player's and library's universal descendant selectors on every card.
export function removeNativeStyles(root, os = "web") {
  const native = new Set(["linux", "macos", "windows", "android"].filter((name) => name !== os));
  const parser = selectorParser();
  root.walkRules((rule) => {
    if (!rule.selector.includes("[data-os=")) return;
    const list = parser.astSync(rule.selector);
    for (let i = list.nodes.length - 1; i >= 0; i--) {
      const selector = list.nodes[i];
      if (selector.first?.type !== "tag" || selector.first.value !== "html") continue;
      for (const node of selector.nodes) {
        if (node.type === "combinator") break;
        if (
          node.type === "attribute" &&
          node.attribute === "data-os" &&
          node.operator === "=" &&
          native.has(node.value)
        ) {
          selector.remove();
          break;
        }
      }
    }
    if (list.nodes.length) rule.selector = list.toString().trim();
    else rule.remove();
  });
}

// Blink 87 invalidates descendants on every class mutation if any sheet
// uses [class~=token] on an ancestor. A class selector has the same
// specificity and lets Blink narrow invalidation to that one token.
export function compileClassTokens(root) {
  const parser = selectorParser((selectors) => {
    selectors.walkAttributes((attr) => {
      if (
        attr.attribute !== "class" ||
        attr.operator !== "~=" ||
        attr.namespace !== undefined ||
        attr.insensitive !== undefined ||
        !attr.value ||
        /[\t\n\f\r ]/.test(attr.value)
      )
        return;
      const token = selectorParser.className({ value: "", spaces: attr.spaces });
      // The setter escapes utility values such as bg-white/[0.18].
      token.value = attr.value;
      attr.replaceWith(token);
    });
  });
  root.walkRules((rule) => {
    if (rule.selector.includes("[class")) rule.selector = parser.processSync(rule.selector);
  });
}

export function expandSelectors(root) {
  const legacy = postcss.atRule({ name: "supports", params: "not selector(:is(*))", nodes: [] });
  const parser = selectorParser();
  function visit(parent, dest) {
    for (const node of parent.nodes) {
      if (node.type === "rule" && /:(?:is|where)\(/.test(node.selector)) {
        const selectors = parser
          .astSync(node.selector, { lossless: false })
          .nodes.flatMap((s) => alternatives(s.nodes));
        if (selectors.length)
          dest.append(node.clone({ selector: [...new Set(selectors)].join(",") }));
      } else if (
        node.type === "atrule" &&
        node.nodes &&
        ["media", "supports"].includes(node.name)
      ) {
        const group = node.clone({ nodes: [] });
        visit(node, group);
        if (group.nodes.length) dest.append(group);
      }
    }
  }
  visit(root, legacy);
  return legacy;
}

// The layer polyfill reserves the global maximum number of IDs in every
// layer, even for Tailwind layers with none. Remove only unused ID ranks.
// Count hashes conservatively (including inside pseudo classes). Do nothing
// if a future polyfill changes where the specificity padding is inserted.
export function compactLayerPadding(root) {
  const pad = ":not(#\\#)";
  const ranks = new Map([[0, 0]]);
  const rules = [];
  let safe = true;
  root.walkRules((rule) => {
    if (!rule.selector.includes("#")) return;
    const selectors = rule.selectors.map((selector) => {
      const text = selector.replaceAll(pad, "");
      const rank = (selector.length - text.length) / pad.length;
      if (rank && !selector.includes(pad.repeat(rank))) safe = false;
      const ids = text.replaceAll(/\\./g, "").split("#").length - 1;
      ranks.set(rank, Math.max(ranks.get(rank) ?? 0, ids));
      return { selector, rank };
    });
    rules.push({ rule, selectors });
  });
  if (!safe) return;
  let removed = 0,
    used = 0;
  const compressed = new Map();
  for (const rank of [...ranks.keys()].sort((a, b) => a - b)) {
    if (rank > used + 1) removed += rank - used - 1;
    compressed.set(rank, pad.repeat(rank - removed));
    used = Math.max(used, rank + ranks.get(rank));
  }
  for (const { rule, selectors } of rules) {
    rule.selector = selectors
      .map(({ selector, rank }) =>
        rank ? selector.replace(pad.repeat(rank), compressed.get(rank)) : selector,
      )
      .join(",");
  }
}

// Chromium 87 checks descendant selectors such as ".games-feed span"
// against every span in other sections. Keep shared selector lists, the
// shell Back control and the independent quick library in the startup CSS.
export function deferGameRules(root) {
  // Game companions also have their own root classes and descendant rules.
  const inGames = (selector) =>
    (selector.startsWith(".games-") && !selector.startsWith(".games-library-back")) ||
    selector.startsWith(".mc-") ||
    /^\.(?:pokemon|league)(?:$|[-.: >+~])/.test(selector);
  root.walkRules((rule) => {
    if (inGames(rule.selector) && rule.selectors.every(inGames)) rule.remove();
  });
}

const text = (root) => root.toString().replaceAll(/(\d)dvh\b/g, "$1vh");

// Chromium 87 ignores whole @layer blocks, which hold every Tailwind utility.
// Returns the sheet to start with and the complete one that Games needs.
export async function convertStyles(css, os) {
  const { root } = await postcss([oklab(), cascadeLayers()]).process(css, { from: undefined });
  removeNativeStyles(root, os);
  compactLayerPadding(root);
  compileClassTokens(root);
  combineTransforms(root);
  const selectors = expandSelectors(root);
  if (selectors.nodes.length) root.append(selectors);
  const full = text(root);
  deferGameRules(root);
  return { startup: text(root), full };
}

// Theme presets set their colors from JavaScript.
export function convertColors(code) {
  return code.replace(/oklch\([\d. %/]+\)/g, (color) => {
    const { root } = postcss([oklab()]).process(".theme{color:" + color + "}", { from: undefined });
    return root.first.first.value;
  });
}

// TV browsers range from Chromium 87 to current ones. Ship both stylesheets and
// let the page pick before its first paint, so newer sets keep native layers.
// Each comes without the Games rules and names the complete one, which Games loads.
export function stylesheetPicker(modern, older) {
  const link = ({ startup, full }) =>
    `'<link rel="stylesheet" href="${startup}" data-games-styles="${full}">'`;
  return (
    "<script>(function(){var m=window.CSSLayerBlockRule&&CSS.supports('color','oklch(0 0 0)')" +
    "&&CSS.supports('translate','0')&&CSS.supports('aspect-ratio','1')&&CSS.supports('width','1cqw');" +
    `document.write(m?${link(modern)}:${link(older)})})()</script>`
  );
}

export function olderBrowserStyles(os) {
  return {
    name: "harbor-older-browser-styles",
    apply: "build",
    enforce: "post",
    renderChunk(code) {
      const converted = convertColors(code);
      return converted === code ? null : { code: converted, map: null };
    },
    generateBundle: {
      order: "post",
      async handler(_options, bundle) {
        const sheets = Object.values(bundle).filter((file) => file.fileName.endsWith(".css"));
        const html = bundle["index.html"];
        if (sheets.length !== 1 || !html)
          this.error(`Expected one stylesheet and index.html, found ${sheets.length} stylesheets`);
        const [sheet] = sheets;
        const modern = String(sheet.source);
        const { startup, full } = await convertStyles(modern, os);
        const name = (prefix) => sheet.fileName.replace(/([^/]+)$/, prefix + "$1");
        this.emitFile({ type: "asset", fileName: name("older-"), source: startup });
        this.emitFile({ type: "asset", fileName: name("older-full-"), source: full });
        const trimmed = postcss.parse(modern);
        deferGameRules(trimmed);
        this.emitFile({ type: "asset", fileName: name("start-"), source: trimmed.toString() });
        const link = new RegExp(`<link rel="stylesheet"[^>]*href="([^"]*${sheet.fileName})"[^>]*>`);
        const href = String(html.source).match(link)?.[1];
        if (!href) this.error("index.html does not load the stylesheet");
        const beside = (prefix) => href.replace(/([^/]+)$/, prefix + "$1");
        html.source = String(html.source).replace(link, () =>
          stylesheetPicker(
            { startup: beside("start-"), full: href },
            { startup: beside("older-"), full: beside("older-full-") },
          ),
        );
      },
    },
  };
}
