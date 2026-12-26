import assert from "node:assert/strict";

export type CssRule = {
  selectors: string[];
  body: string;
  /** The condition of the @media block the rule stands in, "" outside of one. */
  media: string;
};

/** Reads plain style rules, also inside @media. Nested style rules are not supported. */
export function cssRules(text: string): CssRule[] {
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const found: CssRule[] = [];
  let media = "";
  for (const match of plain.matchAll(/@media([^{}]+)\{|([^{}]+)\{([^{}]*)\}|\}/g)) {
    if (match[1] !== undefined) media = match[1].trim();
    else if (match[2] === undefined) media = "";
    else found.push({ selectors: selectorList(match[2]), body: match[3], media });
  }
  return found;
}

/** How strong a selector is, as a browser counts it: ids, then classes, then elements. */
export function selectorWeight(selector: string): number {
  const count = (text: string) => [
    (text.match(/#[\w-]+/g) ?? []).length,
    (text.match(/\.[\w-]+|(?<!:):[\w-]+/g) ?? []).length,
    (text.match(/::[\w-]+|(?:^|[\s>+~])[a-z][\w-]*/gi) ?? []).length,
  ];
  const sum = ([ids, classes, elements]: number[]) => ids * 10_000 + classes * 100 + elements;
  // An attribute counts as a class; :is(), :not() and :has() as the strongest selector in them.
  let text = selector.replace(/\\./g, "_").replace(/\[[^\]]*\]/g, ".a");
  const group = /:(is|not|has|where)\(([^()]*)\)/;
  for (let found = group.exec(text); found; found = group.exec(text)) {
    const [ids, classes, elements] =
      found[1] === "where"
        ? [0, 0, 0]
        : selectorList(found[2])
            .map(count)
            .sort((a, b) => sum(b) - sum(a))[0];
    const same = "#i".repeat(ids) + ".c".repeat(classes) + "::e".repeat(elements);
    text = text.replace(found[0], same);
  }
  return sum(count(text));
}

/** What a sheet says about one property of an element: the strongest rule, of equals the last. */
export function cssValue(rules: CssRule[], el: Element, property: string): string | undefined {
  const declared = new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`);
  let best: { weight: number; value: string } | undefined;
  for (const rule of rules) {
    const value = declared.exec(rule.body)?.[1];
    if (value === undefined) continue;
    for (const selector of rule.selectors) {
      if (!el.matches(selector)) continue;
      const weight = selectorWeight(selector);
      if (!best || weight >= best.weight) best = { weight, value };
    }
  }
  return best?.value.replace(/\s+/g, " ").trim();
}

/** Splits at commas, but not at those inside :is(), :not() or :has(). */
function selectorList(text: string): string[] {
  const parts = [""];
  let depth = 0;
  for (const ch of text) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += ch;
  }
  return parts.map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** What a length comes to in a window of [width, height]: var(), calc(), min(), max() and clamp() worked out. */
export function cssLength(
  rules: CssRule[],
  el: Element,
  property: string,
  [width, height]: readonly [number, number],
): number {
  const here = rules.filter(({ media }) => {
    const least = /^\(min-height:\s*(\d+)px\)$/.exec(media);
    return media === "" || (least !== null && height >= Number(least[1]));
  });
  // A custom property is worked out where it is declared, and inherited from there.
  const written = (name: string, from: Element | null, otherwise?: string): string => {
    for (let at = from; at; at = at.parentElement) {
      const value = cssValue(here, at, name);
      if (value !== undefined) return withoutVars(value, at);
    }
    assert.ok(otherwise !== undefined, `nothing sets ${name}`);
    return withoutVars(otherwise, from);
  };
  const withoutVars = (value: string, at: Element | null): string => {
    const use = /var\((--[\w-]+)(?:,\s*([^()]*))?\)/;
    let text = value;
    for (let found = use.exec(text); found; found = use.exec(text)) {
      text = text.replace(found[0], () => `(${written(found![1], at, found![2])})`);
    }
    return text;
  };
  const value = cssValue(here, el, property);
  assert.ok(value !== undefined, `nothing sets ${property}`);
  const sum = withoutVars(value, el)
    .replace(/(\d*\.?\d+)(px|vw|vh)\b/g, (_, count: string, unit: string) =>
      String(Number(count) * (unit === "px" ? 1 : (unit === "vw" ? width : height) / 100)),
    )
    .replace(/\bcalc\(/g, "(")
    .replace(/\b(min|max)\(/g, "Math.$1(");
  const clamp = (least: number, wanted: number, most: number) =>
    Math.max(least, Math.min(wanted, most));
  return new Function("clamp", `return ${sum};`)(clamp) as number;
}
