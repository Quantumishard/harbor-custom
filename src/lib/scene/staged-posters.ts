import type { PosterImage } from "@/lib/poster-scene-layout";
import { requestPosterBitmap } from "./poster-bitmap";
import type { Texture } from "@solidtv/renderer";
import { loadSceneImage, releaseSceneImage } from "./local-artwork";
import { SceneArtwork } from "./scene-cache";
import { pagePaintQueue } from "./page-paint-queue";
import { canvasSource, type RasterPool } from "./texture-uploads";

export type PosterFace = {
  key: string;
  url?: string;
  draw: (image: PosterImage | null) => HTMLCanvasElement;
};

// A recommendation refresh can replace every visible poster. Prepare the
// replacement outside the live tree so focus, labels and activation all
// keep referring to the same titles until the new row can be committed.
export function stagePosters(
  faces: PosterFace[],
  pool: RasterPool,
  create: (src: ReturnType<typeof canvasSource>["read"]) => Texture,
  ready: (art: SceneArtwork) => void,
  host: HTMLElement,
) {
  const art = new SceneArtwork(6 * 1024 * 1024);
  // A new badge can require a CSS measurement. Let Blink finish laying
  // out the other incoming rows before compiling that poster's template.
  const paints = pagePaintQueue(window, host);
  let current: HTMLImageElement | undefined;
  let request: ReturnType<typeof requestPosterBitmap>;
  let index = 0;
  let stopped = false;
  let detach: (() => void) | undefined;

  const timeout = window.setTimeout(() => {
    cancel();
    ready(art);
  }, 8000);
  function cancel() {
    window.clearTimeout(timeout);
    stopped = true;
    paints.close();
    request?.cancel();
    releaseSceneImage(current);
    current = undefined;
    detach?.();
    art.clear();
  }

  function next() {
    if (stopped) return;
    if (index === faces.length) {
      window.clearTimeout(timeout);
      paints.close();
      ready(art);
      return;
    }
    const face = faces[index++];
    const paint = (image: PosterImage | null) => {
      if (stopped) return;
      paints.add(face, () => {
        try {
          const bitmap = face.draw(image);
          releaseSceneImage(current);
          current = undefined;
          request?.cancel();
          request = undefined;
          const source = canvasSource(bitmap);
          const tx = create(source.read);
          const loaded = () => finish(true);
          const failed = () => finish(false);
          function finish(ok: boolean) {
            detach?.();
            detach = undefined;
            if (ok) {
              art.park(face.key, { texture: tx }, bitmap.width * bitmap.height * 4);
              source.discard(pool);
            } else source.discard();
            next();
          }
          detach = () => {
            tx.off("loaded", loaded);
            tx.off("failed", failed);
          };
          tx.on("loaded", loaded);
          tx.on("failed", failed);
          tx.load();
        } catch {
          cancel();
          ready(art);
        }
      });
    };
    if (!face.url) return paint(null);
    const src = face.url;
    request = requestPosterBitmap(src);
    if (request) {
      void request.bitmap().then((image) => {
        if (stopped) return;
        if (image) paint(image);
        else fallback();
      });
    } else fallback();
    function fallback() {
      const image = (current = new Image());
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.onload = () => {
        if (image.decode)
          void image.decode().then(
            () => paint(image),
            () => paint(null),
          );
        else paint(image);
      };
      image.onerror = () => paint(null);
      loadSceneImage(image, src);
    }
  }
  next();
  return cancel;
}
