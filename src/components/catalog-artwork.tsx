import { useCallback, type ComponentPropsWithoutRef } from "react";
import { isTvBuild } from "@/lib/platform";
import { enqueueArtwork } from "@/lib/scene/artwork-queue";

// Growing the window's margin cannot see through an inner scrollport.
// Keep the horizontal clip so adjacent pages do not fetch metadata.
export function catalogLookahead(el: HTMLElement, fallback: string): IntersectionObserverInit {
  const root = isTvBuild() ? el.closest("[data-catalog-page]") : null;
  return root ? { root, rootMargin: "1080px 0px" } : { rootMargin: fallback };
}

export function CatalogArtworkImage({
  src,
  loading,
  ...props
}: ComponentPropsWithoutRef<"img"> & { src: string }) {
  const queued = isTvBuild();
  const attach = useCallback(
    (image: HTMLImageElement | null) => {
      if (image) return enqueueArtwork(image, src);
    },
    [src],
  );
  // The row already limits mounted columns. A second lazy gate would
  // postpone decoding until the first scroll, even on a cache hit.
  return (
    <img
      key={src}
      {...props}
      ref={queued ? attach : undefined}
      src={queued ? undefined : src}
      loading={queued ? "eager" : loading}
    />
  );
}
