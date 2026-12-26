import type { SyntheticEvent } from "react";

/** Harbor's own game pictures can be absent from a build; show nothing instead of a broken image. */
export function hideMissingBundledArt(event: SyntheticEvent): void {
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  if (!image.getAttribute("src")?.startsWith("/games/")) return;
  image.style.visibility = "hidden";
  image.addEventListener("load", () => image.style.removeProperty("visibility"), { once: true });
}
