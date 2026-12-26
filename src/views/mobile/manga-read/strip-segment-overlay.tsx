import { useLayoutEffect, useState } from "react";
import type { RemoteMangaStripSegment } from "@/lib/remote/protocol";

export function StripSegmentOverlay({
  image,
  segments,
}: {
  image: HTMLImageElement;
  segments: RemoteMangaStripSegment[];
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const update = () => {
      const rect = image.getBoundingClientRect();
      setSize((old) =>
        old.width === rect.width && old.height === rect.height
          ? old
          : { width: rect.width, height: rect.height },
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
      data-remote-segment-overlay
      className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
      style={size}
    >
      {segments
        .filter(
          (s) =>
            s.width === image.naturalWidth &&
            s.height === image.naturalHeight &&
            s.top >= 0 &&
            s.size > 0 &&
            s.top + s.size <= s.height &&
            s.from >= 0 &&
            s.from <= s.top &&
            s.inputHeight >= s.size &&
            s.from + s.inputHeight <= s.height &&
            s.url.startsWith("/manga-upscaled/"),
        )
        .map((s) => (
          <div
            key={s.url}
            className="absolute inset-x-0 overflow-hidden"
            style={{ top: (s.top / s.height) * 100 + "%", height: (s.size / s.height) * 100 + "%" }}
          >
            <img
              src={s.url}
              alt=""
              draggable={false}
              referrerPolicy="no-referrer"
              data-strip-remote-enhanced
              data-manga-night-artwork
              className="absolute left-0 block w-full max-w-none"
              style={{
                height: (s.inputHeight / s.size) * 100 + "%",
                top: ((s.from - s.top) / s.size) * 100 + "%",
                visibility: "hidden",
              }}
              onLoad={(e) => {
                e.currentTarget.style.visibility = "visible";
              }}
              onError={(e) => {
                e.currentTarget.style.visibility = "hidden";
              }}
            />
          </div>
        ))}
    </div>
  );
}
