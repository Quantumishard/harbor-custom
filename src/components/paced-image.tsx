import { useCallback, type ComponentPropsWithoutRef } from "react";
import { isTvBuild } from "@/lib/platform";
import { enqueueArtwork } from "@/lib/scene/artwork-queue";

export function PacedImage({ src, ...props }: ComponentPropsWithoutRef<"img">) {
  const pace = import.meta.env.HARBOR_TV && isTvBuild() && !!src;
  const attach = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image || !src) return;
      return enqueueArtwork(image, src);
    },
    [src],
  );
  // Remount when the URL changes so a late response cannot paint the previous
  // result or trigger its fallback on the recycled image.
  return (
    <img
      {...props}
      key={pace ? src : undefined}
      decoding="async"
      loading={pace ? "eager" : "lazy"}
      src={pace ? undefined : src}
      ref={pace ? attach : undefined}
    />
  );
}
