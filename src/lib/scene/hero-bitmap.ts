import { requestPosterBitmap } from "./poster-bitmap";

// Keep one decoded public backdrop for a quick return. Only the canvas
// survives, never the containing page, request, callbacks or component.
export function heroBitmaps(request = requestPosterBitmap) {
  let parked: { canvas: HTMLCanvasElement; key: string; timer: number } | undefined;
  function release() {
    if (!parked) return;
    window.clearTimeout(parked.timer);
    document.removeEventListener("visibilitychange", clear);
    const { canvas } = parked;
    parked = undefined;
    return canvas;
  }
  function clear() {
    const canvas = release();
    if (canvas) canvas.width = 0;
  }
  return (
    host: HTMLElement,
    url: string,
    profile: string,
    ready: (width: number, height: number) => void,
    fallback: () => void,
  ) => {
    const key = JSON.stringify([profile, url]);
    if (parked && parked.key !== key) clear();
    const prior = release();
    const canvas = prior ?? document.createElement("canvas");
    const renderer = canvas.getContext("bitmaprenderer");
    if (!renderer) {
      fallback();
      return;
    }
    let disposed = false;
    function display() {
      host.append(canvas);
      ready(canvas.width, canvas.height);
    }
    const pending = prior ? undefined : request(url);
    if (prior) display();
    else if (!pending) {
      fallback();
      return;
    } else {
      canvas.className = "h-full w-full object-cover";
      canvas.style.objectPosition = "inherit";
      void pending.bitmap().then((bitmap) => {
        if (disposed) return;
        if (!bitmap) return fallback();
        try {
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          renderer.transferFromImageBitmap(bitmap);
        } catch {
          fallback();
          return;
        }
        display();
      });
    }
    return () => {
      disposed = true;
      pending?.cancel();
      if (canvas.parentNode !== host) return;
      canvas.remove();
      if (document.hidden || canvas.width * canvas.height > 1920 * 1080) {
        canvas.width = 0;
        return;
      }
      clear();
      parked = { canvas, key, timer: window.setTimeout(clear, 10_000) };
      document.addEventListener("visibilitychange", clear);
    };
  };
}
export const mountHeroBitmap = heroBitmaps();
