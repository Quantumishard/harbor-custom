export type Box = { x: number; y: number; width: number; height: number };

/** The area an SVG with this viewBox draws in `box` under the default `xMidYMid meet`. */
export function fitViewBox(box: Box, vbWidth: number, vbHeight: number): Box {
  const scale = Math.min(box.width / vbWidth, box.height / vbHeight);
  const width = vbWidth * scale;
  const height = vbHeight * scale;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
  };
}

/**
 * The `translate(tx, ty) scale(scale)` that, with its transform-origin at `origin`,
 * lays the box `from` onto the box `to`.
 */
export function flipFor(
  origin: { x: number; y: number },
  from: Box,
  to: Box,
): { tx: number; ty: number; scale: number } {
  const scale = to.width / from.width;
  return {
    tx: to.x - origin.x - scale * (from.x - origin.x),
    ty: to.y - origin.y - scale * (from.y - origin.y),
    scale,
  };
}
