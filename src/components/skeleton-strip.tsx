import { memo } from "react";

// One repeating mask keeps the round corners and sweep without starting
// a separate animation for each loading card on the TV.
export const SkeletonStrip = memo(function SkeletonStrip({
  width,
  height,
  radius,
  count,
  captions = false,
  className,
}: {
  width: number;
  height: number;
  radius: number;
  count: number;
  captions?: boolean;
  className: string;
}) {
  const pitch = width + 20;
  const total = captions ? height + 44 : height;
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="${pitch}" height="${total}">
    <rect width="${width}" height="${height}" rx="${radius}"/>
    ${
      captions
        ? `<rect y="${height + 10}" width="${width * 0.6}" height="12" rx="4" opacity=".8333"/>
    <rect y="${height + 32}" width="${width * 0.4}" height="12" rx="4" opacity=".6667"/>`
        : ""
    }
  </svg>`;
  const mask = `url("data:image/svg+xml,${encodeURIComponent(tile)}") repeat-x`;
  return (
    <div
      aria-hidden
      className={`harbor-skel ${className}`}
      style={{ height: total, maxWidth: count * pitch, WebkitMask: mask, mask }}
    />
  );
});
