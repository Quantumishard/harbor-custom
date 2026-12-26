type Mask = { path: Path2D; box: DOMRectReadOnly };
const decoded = new Map<string, Mask>();

// Only consume geometry from embedded vector masks. No attachment to the
// document, SVG paint server, external references or network requests.
function readMask(source: string): Mask {
  const cached = decoded.get(source);
  if (cached) return cached;
  const inline = /^url\(["']?data:image\/svg\+xml,([^"]+)["']?\)$/.exec(source);
  if (!inline) throw new Error("Unsupported scene mask source");
  const root = new DOMParser().parseFromString(
    decodeURIComponent(inline[1]),
    "image/svg+xml",
  ).documentElement;
  if (!(root instanceof SVGSVGElement) || root.querySelector(":not(g):not(path)"))
    throw new Error("Unsupported mask geometry");
  const path = new Path2D();
  const box = root.viewBox.baseVal;
  if (!box.width || !box.height) throw new Error("Missing mask bounds");
  for (const element of root.querySelectorAll("path")) {
    const shape = new Path2D(element.getAttribute("d") ?? "");
    let matrix = new DOMMatrix();
    for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
      if (!(node instanceof SVGGraphicsElement)) continue;
      const transform = node.transform.baseVal.consolidate();
      if (transform) matrix.preMultiplySelf(transform.matrix);
    }
    path.addPath(shape, matrix);
  }
  if (decoded.size >= 8) decoded.delete(decoded.keys().next().value!);
  const mask = { path, box: DOMRectReadOnly.fromRect(box) };
  decoded.set(source, mask);
  return mask;
}

export function cssMask(style: CSSStyleDeclaration, x: number, y: number, w: number, h: number) {
  const source = style.webkitMaskImage || style.maskImage;
  if (!source || source === "none" || !w || !h) return null;
  if (
    (style.webkitMaskSize || style.maskSize) !== "contain" ||
    (style.webkitMaskPosition || style.maskPosition) !== "50% 50%"
  )
    throw new Error("Unsupported mask layout");
  const { path, box } = readMask(source);
  const scale = Math.min(w / box.width, h / box.height);
  const local = new Path2D();
  local.addPath(
    path,
    new DOMMatrix()
      .translate(x + (w - scale * box.width) / 2, y + (h - scale * box.height) / 2)
      .scale(scale)
      .translate(-box.x, -box.y),
  );
  return local;
}
