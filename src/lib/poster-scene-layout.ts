export type PosterImage = HTMLImageElement | ImageBitmap;

type Box = Pick<DOMRect, "top" | "left" | "width" | "height">;

export function coverCrop(
  width: number,
  height: number,
  sourceWidth: number,
  sourceHeight: number,
) {
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const w = sourceWidth * scale;
  const h = sourceHeight * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

// Give Skia the actual source rectangle. Drawing a scaled panoramic
// image behind a clip can trigger a full JPEG decode on the LG main thread.
export function drawCover(
  c: CanvasRenderingContext2D,
  image: PosterImage,
  x: number,
  y: number,
  width: number,
  height: number,
  focalX = 0.5,
  focalY = 0.5,
  layout?: Box,
) {
  if (width <= 0 || height <= 0) return;
  const sw = "naturalWidth" in image ? image.naturalWidth : image.width;
  const sh = "naturalHeight" in image ? image.naturalHeight : image.height;
  if (layout && layout.width > 0 && layout.height > 0 && sw && sh) {
    // Blink snaps the fitted image and the clip independently in page
    // coordinates. Centering inside an already rounded texture shifts the
    // artwork when focus returns the slot to its native button.
    const fit = Math.max(layout.width / sw, layout.height / sh);
    const left = layout.left + (layout.width - sw * fit) * focalX;
    const top = layout.top + (layout.height - sh * fit) * focalY;
    const originX = Math.round(left);
    const originY = Math.round(top);
    const clipX = Math.round(layout.left);
    const clipY = Math.round(layout.top);
    const sx = sw / Math.max(1, Math.round(left + sw * fit) - originX);
    const sy = sh / Math.max(1, Math.round(top + sh * fit) - originY);
    c.drawImage(
      image,
      (clipX - originX) * sx,
      (clipY - originY) * sy,
      (Math.round(layout.left + layout.width) - clipX) * sx,
      (Math.round(layout.top + layout.height) - clipY) * sy,
      x,
      y,
      width,
      height,
    );
    return;
  }
  const scale = Math.min(sw / width, sh / height);
  const w = width * scale,
    h = height * scale;
  c.drawImage(image, (sw - w) * focalX, (sh - h) * focalY, w, h, x, y, width, height);
}

// Leave partial cards in the original scroller. Painting over the scroller's
// edge would lose its clip, particularly on RTL shelves and narrow layouts.
export function posterPlacement(rect: Box, surface: Box, track: Box) {
  const x = rect.left - surface.left;
  const y = rect.top - surface.top;
  if (
    rect.width < 2 ||
    rect.height < 2 ||
    rect.width > 600 ||
    rect.height > 600 ||
    x < 0 ||
    y < 0 ||
    x + rect.width > surface.width ||
    y + rect.height > surface.height ||
    rect.left < track.left ||
    rect.left + rect.width > track.left + track.width ||
    rect.top < track.top ||
    rect.top + rect.height > track.top + track.height
  )
    return null;
  return { x, y, w: rect.width, h: rect.height };
}
