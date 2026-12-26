/** @jsxImportSource @/lib/scene */
import type { CSSProperties, ReactNode } from "react";

export function ShelfHeading({
  title,
  className,
  size,
  scale,
}: {
  title: ReactNode;
  className: string;
  size: number;
  /** Lets a theme set --row-title-size from this scale; without a theme's size, `size` counts. */
  scale?: number;
}) {
  return (
    <h3
      className={`truncate font-medium tracking-tight ${className}`}
      style={
        scale === undefined
          ? { fontSize: size }
          : ({
              "--row-title-px": `${size}px`,
              "--row-title-scale": scale,
              fontSize: "var(--row-title-size, var(--row-title-px))",
            } as CSSProperties)
      }
    >
      {title}
    </h3>
  );
}
