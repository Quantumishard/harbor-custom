import { Award } from "lucide-react";
import { useState } from "react";

const failed = new Set<string>();

/** A profile badge's picture, or a plain medal when the server has no such file. */
export function BadgeImage({
  src,
  alt = "",
  className = "",
}: {
  src?: string;
  alt?: string;
  className?: string;
}) {
  const [, retry] = useState(0);
  if (!src || failed.has(src))
    return (
      <Award
        className={`text-ink-muted ${className}`}
        aria-hidden={alt ? undefined : true}
        aria-label={alt || undefined}
        role={alt ? "img" : undefined}
      />
    );
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className={className}
      onError={() => {
        failed.add(src);
        retry((n) => n + 1);
      }}
    />
  );
}
