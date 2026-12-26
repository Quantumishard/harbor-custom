/** Rules, scripts and markup that name this attribute were written for the phone layout. */
const PHONE_HOOK = "data-harbor-phone-layout";

// Everything else in a desktop theme (sizes, positions, what is shown) is arranged around a
// sidebar and a wide window, and pulls the phone's own layout apart.
const PAINT =
  /^(--|color$|background|border-(?!spacing|collapse)|outline|box-shadow$|text-shadow$|text-decoration|text-transform$|font-(family|style|weight|feature-settings|variation-settings)$|letter-spacing$|fill|stroke|accent-color$|caret-color$|scrollbar-color$|-webkit-text-(fill-color|stroke)|(-webkit-)?backdrop-filter$)/;

const BACKDROP = /^(html|:root|body|#root)[^\s>+~,]*::?(before|after)$/;

type ThemeCode = { css: string; js: string; html: string };

function isBackdrop(selector: string): boolean {
  return selector.split(",").every((part) => BACKDROP.test(part.trim()));
}

function paintRules(rules: CSSRuleList): string {
  let out = "";
  for (const rule of Array.from(rules)) {
    if ("selectorText" in rule && "style" in rule) {
      const styled = rule as CSSStyleRule;
      if (!isBackdrop(styled.selectorText) && !styled.selectorText.includes(PHONE_HOOK)) {
        for (const name of Array.from(styled.style)) {
          if (!PAINT.test(name)) styled.style.removeProperty(name);
        }
      }
      const nested = styled.cssRules?.length ? paintRules(styled.cssRules) : "";
      if (styled.style.length || nested) {
        out += `${styled.selectorText}{${styled.style.cssText}${nested}}\n`;
      }
    } else if ("cssRules" in rule && !/^@(-webkit-)?keyframes/i.test(rule.cssText)) {
      const inner = paintRules((rule as CSSGroupingRule).cssRules);
      if (inner) out += `${rule.cssText.slice(0, rule.cssText.indexOf("{"))}{${inner}}\n`;
    } else {
      out += `${rule.cssText}\n`;
    }
  }
  return out;
}

/** Keep a stylesheet's colours, fonts, borders and page backdrops, and drop its layout. */
export function paintOnlyCss(css: string): string {
  if (!css.trim()) return "";
  // A detached document parses the sheet without loading or applying anything.
  const style = document.implementation.createHTMLDocument("").createElement("style");
  style.textContent = css;
  style.ownerDocument.head.appendChild(style);
  return style.sheet ? paintRules(style.sheet.cssRules) : "";
}

/**
 * What a theme may bring to the phone layout. Desktop markup and scripts build menus and panels
 * that would lie on top of the phone's own, so they need to say they are meant for it.
 */
export function themeCodeForPhone(code: ThemeCode): ThemeCode {
  const forPhone = (part: string) => (part.includes(PHONE_HOOK) ? part : "");
  return { css: paintOnlyCss(code.css), js: forPhone(code.js), html: forPhone(code.html) };
}
