/** Manga paper uses a finer bending mesh than the generic ebook viewer.
 * Bound tessellation on long chapters and lower-power mobile devices. */
export function mangaPaperOptions(pageCount: number, mobile: boolean, reduceMotion: boolean) {
  const manyPages = pageCount > 160;
  return {
    pageSegmentsW: mobile || manyPages ? 18 : 28,
    pageSegmentsH: mobile || manyPages ? 2 : 4,
    pageHardness: 1.5,
    coverHardness: 1.65,
    pageFlipDuration: reduceMotion ? 0 : 0.76,
    antialias: !mobile,
    shadowOpacity: 0.46,
    pageRoughness: 1,
    pageMetalness: 0,
    pageMiddleShadowSize: 5,
  };
}

/** Convert a logical reading turn to the physical WebGL turn direction. */
export function physicalBookTurn(dir: "next" | "prev", rtl: boolean): "next" | "prev" {
  return rtl ? (dir === "next" ? "prev" : "next") : dir;
}

/** Smooth release of a partially turned page. Endpoints have zero velocity. */
export function paperReturnProgress(t: number) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}
