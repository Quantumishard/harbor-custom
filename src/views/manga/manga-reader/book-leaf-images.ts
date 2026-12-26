import type { BookLeaf } from "@/lib/manga/book-spread-layout";
import { cropPixels, pageBorderCrop } from "@/lib/manga/border-crop";
import { chapterImageBlob } from "./chapter-image-cache";

const loaders = new Map<string, () => Promise<ImageBitmap>>();
let nextId = 0;
export const bookLeafLoader = (url: string) => loaders.get(url);

export function registerBookLeafImages(
  leaves: readonly BookLeaf[],
  pages: readonly string[],
  headers: Record<string, Record<string, string>> | undefined,
  aspect: number,
  cropBorders = false,
) {
  const id = ++nextId;

  const urls = leaves.map((_, i) => new URL(`/__harbor_book_leaf/${id}/${i}`, location.href).href);
  const originalBlob = async (url: string) => {
    if ("__TAURI_INTERNALS__" in window) return chapterImageBlob(url, headers?.[url]);
    const response = await fetch(url);
    if (!response.ok) throw new Error("Book page unavailable");
    return response.blob();
  };
  const draw = async (leaf: BookLeaf, override?: string) => {
    // Keep identical leaf geometry, but do not downsample enhanced pages
    // to the original 1600px texture before the WebGL renderer sees them.
    const height = override ? 2048 : 1600;
    const width = Math.max(1, Math.round(height / aspect));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Book leaf canvas unavailable");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    if (leaf.page !== null) {
      const url = override ?? pages[leaf.page];
      let blob: Blob;
      if (!override && "__TAURI_INTERNALS__" in window) {
        blob = await chapterImageBlob(url, headers?.[url]);
      } else {
        const r = await fetch(url);
        if (!r.ok) throw new Error("Book page unavailable");
        blob = await r.blob();
      }
      const bitmap = await createImageBitmap(blob);
      try {
        const spread = leaf.part === "left" || leaf.part === "right";
        const available = spread ? width * 2 : width;
        const original = pages[leaf.page];
        const info = cropBorders
          ? await pageBorderCrop(JSON.stringify([original, headers?.[original], 0]), () =>
              override ? originalBlob(original) : Promise.resolve(blob),
            )
          : null;
        const region = info
          ? cropPixels(bitmap.width, bitmap.height, info.crop)
          : { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
        const scale = Math.min(available / region.width, height / region.height);
        const w = region.width * scale,
          h = region.height * scale;
        const x = (available - w) / 2 - (leaf.part === "right" ? width : 0);
        ctx.drawImage(
          bitmap,
          region.x,
          region.y,
          region.width,
          region.height,
          x,
          (height - h) / 2,
          w,
          h,
        );
      } finally {
        bitmap.close();
      }
    }
    return canvas.transferToImageBitmap();
  };
  urls.forEach((url, i) => loaders.set(url, () => draw(leaves[i])));
  return {
    urls,
    draw: (i: number, override: string) => draw(leaves[i], override),
    dispose: () => urls.forEach((url) => loaders.delete(url)),
  };
}
