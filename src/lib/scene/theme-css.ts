// Match the CSS sizes used by the poster and the separate animated ring.
export function sceneRadius(value: string, em: number, rem: number) {
  const match = /^(\d*\.?\d+)(px|rem|em)?$/i.exec(value.trim());
  if (!match) return;
  const n = Number(match[1]),
    unit = match[2]?.toLowerCase();
  if (!unit && n !== 0) return;
  return n * (unit === "em" ? em : unit === "rem" ? rem : 1);
}

// Let the browser resolve viewport units and length arithmetic. Percent
// radii depend on both card dimensions and cannot use a single ring radius.
function responsiveLength(value: string) {
  return (
    /^(?:\d*\.?\d+(?:vw|vh|vmin|vmax)|(?:clamp|min|max|calc)\(.+\))$/i.test(value) &&
    !/%|(?:var|env|attr)\(/i.test(value) &&
    typeof CSS !== "undefined" &&
    CSS.supports("column-gap", value)
  );
}

export function resolvedRadius(host: HTMLElement, value: string, em: number) {
  const simple = sceneRadius(
    value,
    em,
    /rem$/i.test(value) ? parseFloat(getComputedStyle(document.documentElement).fontSize) : 16,
  );
  if (simple !== undefined || !responsiveLength(value)) return simple;
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;font:inherit";
  probe.style.borderTopLeftRadius = value;
  host.appendChild(probe);
  try {
    return sceneRadius(getComputedStyle(probe).borderTopLeftRadius, em, 16);
  } finally {
    probe.remove();
  }
}

// These pseudo-elements stay in the compositor outside the translated
// card tree. Never let a theme redefine a Harbor animation on a real node.
const decoration = /^(?::root|html|body|#root|\[data-bp-root\])::(?:before|after)$/;
// applyTheme sets these attributes on the document root. A scoped palette
// inherits like the unqualified version. Keep descendant overrides native.
const themeScope =
  /^(?:html|:root)?(?:\[data-theme-(?:mode|layout|card|button|primary|bokeh)="[\w-]+"\])+(?=$|::|\s)/;

function paletteTarget(selector: string) {
  const scope = themeScope.exec(selector);
  if (!scope) return selector;
  const rest = selector.slice(scope[0].length);
  return !rest || rest.startsWith("::") ? "html" + rest : rest.trimStart();
}

const themeMotion = /^(?:harbor-)?theme-[\w-]+$/;

function decorativeMotion(rule: CSSKeyframesRule) {
  if (!themeMotion.test(rule.name)) return false;
  for (const frame of Array.from(rule.cssRules)) {
    const { style } = frame as CSSKeyframeRule;
    for (let i = 0; i < style.length; i++) {
      if (!["opacity", "transform", "animation-timing-function"].includes(style.item(i)))
        return false;
    }
  }
  return true;
}

function decorationStyle(style: CSSStyleDeclaration) {
  if (style.position && style.position !== "fixed") return false;
  if (style.pointerEvents && style.pointerEvents !== "none") return false;
  if (
    style.animationName &&
    !style.animationName
      .split(",")
      .every((part) => part.trim() === "none" || themeMotion.test(part.trim()))
  )
    return false;
  for (let i = 0; i < style.length; i++) {
    const name = style.item(i);
    if (
      !/^(?:content|position|pointer-events|z-index|inset|top|right|bottom|left|width|height|opacity|transform(?:-origin)?|border-radius|box-shadow|background(?:-[\w-]+)?|animation(?:-[\w-]+)?)$/.test(
        name,
      )
    )
      return false;
  }
  return true;
}

// The probes resolve the actual cascade for inherited theme tokens.
export function paletteRules(rules: CSSRuleList, inherited?: ReadonlySet<string>) {
  // A reduced-motion or responsive rule can change a layer declared
  // elsewhere. Match the exact selector, including its theme scope. A
  // conditional declaration cannot guarantee a layer outside its group.
  const fixed = new Set(inherited);
  for (const rule of Array.from(rules)) {
    if (!("selectorText" in rule) || !("style" in rule)) continue;
    const { style, selectorText } = rule as CSSStyleRule;
    if (style.position === "fixed" && style.pointerEvents === "none")
      for (const part of selectorText.split(",")) fixed.add(part.trim());
  }
  for (const rule of Array.from(rules)) {
    if (rule.type === 7) {
      if (!decorativeMotion(rule as CSSKeyframesRule)) return false;
      continue;
    }
    // Media and supports rules can nest, but must be safe in both states.
    if (rule.type === 4 || rule.type === 12) {
      if (!("cssRules" in rule) || !paletteRules((rule as CSSGroupingRule).cssRules, fixed))
        return false;
      continue;
    }
    if (!("selectorText" in rule) || !("style" in rule)) return false;
    // Newer engines can retain nested selectors inside a style rule.
    const styleRule = rule as CSSStyleRule;
    if (styleRule.cssRules?.length) return false;
    const { style } = styleRule;
    const parts = styleRule.selectorText.split(",").map((part) => part.trim());
    const selectors = parts.map(paletteTarget);
    if (selectors.every((part) => decoration.test(part))) {
      if (!parts.every((part) => fixed.has(part)) || !decorationStyle(style)) return false;
      continue;
    }
    if (
      !selectors.every((part) =>
        [":root", "html", "body", "#root", "[data-bp-root]"].includes(part),
      )
    )
      return false;
    for (let i = 0; i < style.length; i++) {
      const name = style.item(i);
      // Private palette aliases can feed the public color and font tokens.
      if (/^--(?:theme|palette)-[\w-]+$/.test(name)) continue;
      if (name === "--bp-track-gap" || name === "--bp-row-gap") {
        const value = style.getPropertyValue?.(name)?.trim();
        if (
          !value ||
          (!/^(?:0|(?:\d*\.)?\d+(?:px|rem|em|vw|vh))$/i.test(value) && !responsiveLength(value))
        )
          return false;
        continue;
      }
      if (/^--(?:poster-radius|bp-r-(?:xs|sm|md|lg))$/.test(name)) {
        const value = style.getPropertyValue(name).trim();
        if (sceneRadius(value, 1, 1) === undefined && !responsiveLength(value)) return false;
        continue;
      }
      if (
        !/^--(?:color-[\w-]+|font-(?:display|sans)|bp-(?:primary|on-primary|button-radius|page|void|glass|on|touch|edge(?:-2)?|panel(?:-2)?|plate-lo|plate-hi|focus-stroke|focus-face|live|scrim-up|scrim-side))$/.test(
          name,
        )
      )
        return false;
    }
  }
  return true;
}

const cache = new Map<string, boolean>();
export function supportsSceneCss(css: string | undefined) {
  if (!css?.trim()) return true;
  const hit = cache.get(css);
  if (hit !== undefined) return hit;
  let ok = false;
  try {
    if (css.length <= 65536 && !/@(?!(?:media|supports|keyframes)\b)/i.test(css)) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      ok = sheet.cssRules.length > 0 && paletteRules(sheet.cssRules);
    }
  } catch {
    // Browsers without constructable sheets use the regular DOM theme.
  }
  if (css.length <= 65536) {
    if (cache.size >= 4) cache.delete(cache.keys().next().value!);
    cache.set(css, ok);
  }
  return ok;
}
