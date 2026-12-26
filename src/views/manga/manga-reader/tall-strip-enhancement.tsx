import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cachedMangaPage, upscaleMangaPage } from "@/lib/manga/upscale";
import { stripSegments } from "@/lib/manga/upscale/strip-segments";
import { registerLiveStripSegment } from "./live-strip-segments";
import { gpuJobs, registerVisibleUpscaleDemand } from "@/lib/manga/upscale/gpu-scheduler";

type Segment = ReturnType<typeof stripSegments>[number];

function StripTile({
  image,
  cacheId,
  pageKey,
  segment,
  height,
}: {
  image: HTMLImageElement;
  cacheId: string;
  pageKey: string;
  segment: Segment;
  height: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let alive = true,
      near = false,
      visible = false,
      running = false;
    let objectUrl: string | undefined;
    let unregisterLive: (() => void) | undefined;
    let timer = 0;
    const key = JSON.stringify([
      "strip-v1",
      cacheId,
      image.naturalWidth,
      height,
      segment.from,
      segment.inputHeight,
    ]);
    const valid = () => alive && near;
    const drop = () => {
      unregisterLive?.();
      unregisterLive = undefined;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = undefined;
      setSrc(undefined);
    };
    const run = async () => {
      timer = 0;
      if (!valid() || running || objectUrl) return;
      running = true;
      gpuJobs.wake();
      try {
        let blob = await cachedMangaPage(key);
        if (!blob && valid()) {
          const bitmap = await createImageBitmap(
            image,
            0,
            segment.from,
            image.naturalWidth,
            segment.inputHeight,
          );
          if (!valid()) {
            bitmap.close();
            return;
          }
          blob = await upscaleMangaPage(key, bitmap, () => !visible, valid);
        }
        if (!blob || !valid()) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
        unregisterLive = registerLiveStripSegment({
          key,
          pageKey,
          width: image.naturalWidth,
          height,
          ...segment,
          blob,
        });
      } catch {
        // The original strip remains visible; revisit the segment to retry.
      } finally {
        running = false;
        gpuJobs.wake();
      }
    };
    const schedule = () => {
      if (near && !objectUrl && !running && !timer)
        timer = window.setTimeout(() => void run(), visible ? 0 : 150);
    };
    const root = image.closest("[data-reader-scroll]");
    const unregister = registerVisibleUpscaleDemand(
      () => alive && visible && !objectUrl && (running || !!timer),
    );
    const nearby = new IntersectionObserver(
      ([entry]) => {
        near = entry.isIntersecting;
        if (near) schedule();
        else {
          window.clearTimeout(timer);
          timer = 0;
          drop();
        }
      },
      { root, rootMargin: "50% 0px" },
    );
    const foreground = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (visible) {
          near = true;
          schedule();
        }
        gpuJobs.wake();
      },
      { root },
    );
    nearby.observe(el);
    foreground.observe(el);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      nearby.disconnect();
      foreground.disconnect();
      unregister();
      unregisterLive?.();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image, cacheId, pageKey, segment.top, segment.from, segment.inputHeight, height]);
  return (
    <div
      ref={ref}
      data-strip-segment={segment.top}
      className="absolute inset-x-0 overflow-hidden"
      style={{
        top: (segment.top / height) * 100 + "%",
        height: (segment.size / height) * 100 + "%",
      }}
    >
      {src && (
        <img
          src={src}
          alt=""
          aria-hidden
          draggable={false}
          data-manga-night-artwork
          data-strip-enhanced
          className="absolute left-0 block w-full max-w-none"
          style={{
            height: (segment.inputHeight / segment.size) * 100 + "%",
            top: ((segment.from - segment.top) / segment.size) * 100 + "%",
          }}
        />
      )}
    </div>
  );
}

export function TallStripEnhancement({
  image,
  cacheId,
  pageKey,
}: {
  image: HTMLImageElement;
  cacheId: string;
  pageKey: string;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const update = () => {
      const r = image.getBoundingClientRect();
      setSize((old) =>
        old.width === r.width && old.height === r.height
          ? old
          : { width: r.width, height: r.height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(image);
    return () => observer.disconnect();
  }, [image]);
  if (!size.width || !size.height) return null;
  return (
    <div
      aria-hidden
      data-segmented-upscale
      className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
      style={size}
    >
      {stripSegments(image.naturalWidth, image.naturalHeight).map((segment) => (
        <StripTile
          key={segment.top}
          image={image}
          cacheId={cacheId}
          pageKey={pageKey}
          segment={segment}
          height={image.naturalHeight}
        />
      ))}
    </div>
  );
}
