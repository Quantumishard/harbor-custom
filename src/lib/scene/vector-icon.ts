import { Children, isValidElement, type ReactNode } from "react";

const vectorAttrs = new Set([
  "viewBox",
  "width",
  "height",
  "x",
  "y",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x1",
  "x2",
  "y1",
  "y2",
  "d",
  "points",
  "fill",
  "stroke",
  "strokeWidth",
  "strokeLinecap",
  "strokeLinejoin",
  "opacity",
  "fontFamily",
  "fontWeight",
  "fontSize",
  "textAnchor",
  "letterSpacing",
]);

// Build only the local shapes understood by vectorIcon. The measured probe
// can inherit the same typeface and currentColor as the rest of the card.
export function vectorProbe(node: ReactNode) {
  const parts: { tag: string; attributes: Record<string, string>; text?: string }[] = [];
  function collect(n: ReactNode, root = false) {
    if (
      !isValidElement<Record<string, unknown>>(n) ||
      typeof n.type !== "string" ||
      !(root ? n.type === "svg" : /^(?:rect|text|path|line|polyline|polygon|circle)$/.test(n.type))
    )
      throw new Error("Unsupported SVG element");
    const attributes: Record<string, string> = {};
    const { children, ...props } = n.props;
    for (const [key, value] of Object.entries(props)) {
      if (
        value == null ||
        key.startsWith("aria-") ||
        key === "role" ||
        (key === "preserveAspectRatio" && value === "xMidYMid meet")
      )
        continue;
      if (key !== "className" && !vectorAttrs.has(key))
        throw new Error("Unsupported SVG attribute");
      if (
        (typeof value !== "string" && typeof value !== "number") ||
        ((key === "fill" || key === "stroke") &&
          !/^(?:none|currentColor|#[a-f0-9]{3,8})$/i.test(String(value)))
      )
        throw new Error("Unsupported SVG value");
      const name =
        key === "className"
          ? "class"
          : key === "viewBox"
            ? key
            : key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
      attributes[name] = String(value);
    }
    if (root) {
      parts.push({ tag: n.type, attributes });
      Children.forEach(children as ReactNode, (child) => {
        if (child != null) collect(child);
      });
    } else {
      if (
        children != null &&
        (n.type !== "text" || (typeof children !== "string" && typeof children !== "number"))
      )
        throw new Error("Unsupported SVG content");
      parts.push({
        tag: n.type,
        attributes,
        text: children == null ? undefined : String(children),
      });
    }
  }
  collect(node, true);
  return {
    key: JSON.stringify(parts),
    create() {
      const elements = parts.map(({ tag, attributes, text }) => {
        const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
        for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
        if (text != null) el.textContent = text;
        return el;
      });
      const [svg, ...children] = elements;
      svg.append(...children);
      return svg;
    },
  };
}

// Read the geometry already emitted by React icon components. Unsupported
// paint servers and transforms stay in the browser's normal SVG renderer.
function geometry(el: Element) {
  const number = (name: string) => Number(el.getAttribute(name));
  if (el.hasAttribute("transform")) throw new Error("Transformed SVG");
  if (el.localName === "path") return new Path2D(el.getAttribute("d") ?? "");
  const path = new Path2D();
  if (el.localName === "circle") path.arc(number("cx"), number("cy"), number("r"), 0, 2 * Math.PI);
  else if (el.localName === "rect") {
    const x = number("x"),
      y = number("y"),
      w = number("width"),
      h = number("height");
    const radius = Math.min(number("rx") || number("ry"), w / 2, h / 2);
    if (radius > 0) {
      path.moveTo(x + radius, y);
      path.arcTo(x + w, y, x + w, y + h, radius);
      path.arcTo(x + w, y + h, x, y + h, radius);
      path.arcTo(x, y + h, x, y, radius);
      path.arcTo(x, y, x + w, y, radius);
      path.closePath();
    } else path.rect(x, y, w, h);
  } else if (el.localName === "line") {
    path.moveTo(number("x1"), number("y1"));
    path.lineTo(number("x2"), number("y2"));
  } else if (el.localName === "polyline" || el.localName === "polygon") {
    const coords = (el.getAttribute("points") ?? "").trim().split(/[ ,]+/).map(Number);
    for (let i = 0; i < coords.length; i += 2) path.lineTo(coords[i], coords[i + 1]);
    if (el.localName === "polygon") path.closePath();
  } else throw new Error("Unsupported SVG geometry");
  return path;
}

export function vectorIcon(svg: SVGSVGElement) {
  const { x, y, width, height } = svg.viewBox.baseVal;
  if (!width || !height) throw new Error("Missing icon bounds");
  const transform = svg.parentElement?.style.transform;
  const mirrored = transform === "scaleX(-1)";
  const paths = Array.from(svg.children).map((el) => {
    const s = getComputedStyle(el);
    if (s.stroke.includes("url(") || s.fill.includes("url("))
      throw new Error("Unsupported SVG paint");
    const label = el.localName === "text";
    if (label && (el.childElementCount || el.hasAttribute("transform") || s.stroke !== "none"))
      throw new Error("Unsupported SVG label");
    return {
      label: label
        ? {
            value: el.textContent ?? "",
            x: Number(el.getAttribute("x")),
            y: Number(el.getAttribute("y")),
            align: s.textAnchor === "middle" ? "center" : s.textAnchor === "end" ? "right" : "left",
            font: s.fontStyle + " " + s.fontWeight + " " + s.fontSize + " " + s.fontFamily,
            spacing: s.letterSpacing,
          }
        : undefined,
      path: label ? undefined : geometry(el),
      fill: s.fill,
      stroke: s.stroke,
      lineWidth: parseFloat(s.strokeWidth),
      cap: s.strokeLinecap as CanvasLineCap,
      join: s.strokeLinejoin as CanvasLineJoin,
      opacity: Number(s.opacity),
    };
  });
  return (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const scale = Math.min(w / width, h / height);
    if (mirrored) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.translate((w - width * scale) / 2, (h - height * scale) / 2);
    ctx.scale(scale, scale);
    ctx.translate(-x, -y);
    for (const p of paths) {
      ctx.save();
      ctx.globalAlpha *= p.opacity;
      if (p.fill !== "none") {
        ctx.fillStyle = p.fill;
        if (p.label) {
          ctx.font = p.label.font;
          ctx.textAlign = p.label.align as CanvasTextAlign;
          ctx.textBaseline = "alphabetic";
          if ("letterSpacing" in ctx)
            ctx.letterSpacing = p.label.spacing === "normal" ? "0px" : p.label.spacing;
          ctx.fillText(p.label.value, p.label.x, p.label.y);
        } else if (p.path) ctx.fill(p.path);
      }
      if (p.path && p.stroke !== "none") {
        ctx.strokeStyle = p.stroke;
        ctx.lineWidth = p.lineWidth;
        ctx.lineCap = p.cap;
        ctx.lineJoin = p.join;
        ctx.stroke(p.path);
      }
      ctx.restore();
    }
  };
}
