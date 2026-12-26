import { clearOf } from "@/lib/scene/css-gradient";
import { SceneCache } from "@/lib/scene/scene-cache";
import { activeProfileId } from "@/lib/active-profile-id";
import { bpRingMoving, subscribeBpRingMotion } from "../bp-ring-motion";

function mosaicFrame(key: string, canvas: HTMLCanvasElement, color: string) {
  return {
    key,
    canvas,
    color,
    destroy() {
      canvas.width = 0;
    },
  };
}
type MosaicFrame = ReturnType<typeof mosaicFrame>;
let cache: SceneCache<MosaicFrame> | undefined;
function pageColor(wall: HTMLElement) {
  return getComputedStyle(wall).getPropertyValue("--bp-page").trim() || "#111213";
}

// On webOS, six drifting columns underneath a masked surface force the
// compositor to blend every poster again on each frame of rail movement.
// Bake the decoration once. Only the background moves, at its own pace.
export function prepareSearchMosaic(wall: HTMLElement, drift: boolean, posters: string[]) {
  // Reuse just the finished backdrop across a short tab change. Rebuilding
  // it competes with the first row for downloads, decodes and GPU uploads.
  const urls = Array.from(new Set(posters)).slice(0, 12);
  const key = JSON.stringify([activeProfileId(), urls]);
  const frames = (cache ??= new SceneCache<MosaicFrame>(document));
  let frame = frames.take(key);
  if (frame && frame.color !== pageColor(wall)) {
    frame.destroy();
    frame = undefined;
  }
  const images: HTMLImageElement[] = [];
  const canvas = frame?.canvas ?? document.createElement("canvas");
  const w = 960,
    h = 540;
  if (!frame) {
    canvas.width = w;
    canvas.height = h;
  }
  const c = canvas.getContext("2d");
  if (!c) return;
  let stopped = false;
  let painted = false;
  let animation: Animation | undefined;
  let elapsed = 0;
  const previous = wall.style.cssText;
  const resume = () => {
    if (
      !drift ||
      bpRingMoving() ||
      !painted ||
      animation ||
      document.activeElement?.matches('[data-scene-home="search"],[data-scene-catalog="grid"]')
    )
      return;
    animation = wall.animate(
      [
        { transform: "scale(1.12) translate(-1%,-4%)" },
        { transform: "scale(1.12) translate(1%,4%)" },
      ],
      { duration: 30000, direction: "alternate", iterations: Infinity },
    );
    animation.currentTime = elapsed;
  };
  const focus = (event: FocusEvent) => {
    if (
      !(event.target instanceof Element) ||
      !event.target.matches('[data-scene-home="search"],[data-scene-catalog="grid"]')
    ) {
      resume();
      return;
    }
    pause();
  };
  function pause() {
    if (!animation) return;
    elapsed = Number(animation.currentTime) || 0;
    // Pausing alone leaves the animated layer promoted on Chromium 87.
    wall.style.transform = getComputedStyle(wall).transform;
    animation.cancel();
    animation = undefined;
  }
  const stopMotion = subscribeBpRingMotion(() => (bpRingMoving() ? pause() : resume()));
  function capture() {
    if (!c || stopped) return;
    if (!images.length) return;
    const page = pageColor(wall);
    c.fillStyle = page;
    c.fillRect(0, 0, w, h);
    c.save();
    c.translate(w / 2, h / 2);
    c.rotate((-14 * Math.PI) / 180);
    c.scale(1.55, 1.55);
    c.globalAlpha = 0.32;
    const size = w * 0.11;
    let index = 0;
    for (let x = 0; x < 6; x++) {
      for (let y = -2; y < 2; y++) {
        c.drawImage(
          images[index++ % images.length],
          (x - 2.5) * 0.126 * w - size / 2,
          y * 0.181 * w,
          size,
          1.5 * size,
        );
      }
    }
    c.restore();
    const shade = c.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, w * 0.66);
    shade.addColorStop(0, clearOf(page));
    shade.addColorStop(1, page);
    c.fillStyle = shade;
    c.fillRect(0, 0, w, h);
    if (images.length === urls.length) frame = mosaicFrame(key, canvas, page);
    present();
  }
  function present() {
    // Present the decoded wall directly. A JPEG round trip delays the
    // first frame and is unavailable for cross-origin artwork on webOS.
    canvas.style.cssText = "display:block;width:100%;height:100%";
    wall.append(canvas);
    painted = true;
    images.length = 0;
    Object.assign(wall.style, { opacity: "1", maskImage: "none", webkitMaskImage: "none" });
    window.addEventListener("focusin", focus);
    resume();
  }
  // This wall is decorative. Decode a bounded set of unique posters once
  // and release them instead of keeping 48 animated images under the results.
  let next = 0;
  async function load() {
    while (!stopped && next < urls.length) {
      const image = new Image();
      image.decoding = "async";
      image.src = urls[next++];
      try {
        await image.decode();
        if (!stopped && image.naturalWidth) images.push(image);
      } catch {
        // A missing poster can be filled by another column.
      }
    }
  }
  if (frame) present();
  else void Promise.all([load(), load()]).then(capture);
  return () => {
    stopped = true;
    stopMotion();
    window.removeEventListener("focusin", focus);
    images.length = 0;
    animation?.cancel();

    wall.style.cssText = previous;
    canvas.remove();
    if (frame) frames.park(frame);
  };
}
