/**
 * Where the splash logo docks: the chrome's own mark (`data-boot-dock="mark"`, set by
 * `HarborMark bootDock`) and the sidebar's Fraunces label (`data-boot-dock="word"`). Custom
 * logos, the kids label and layouts that print "Harbor" in their own type carry no attribute.
 */
export type DockTargets = {
  mark: Element | null;
  word: Element | null;
  reason: "ok" | "mark-only" | "none";
  why: string;
};

const PARKED = "[hidden], [inert], [data-layer-inactive]";

function usable(
  element: Element,
  view: Window,
  elementFromPoint: (x: number, y: number) => Element | null,
): boolean {
  if (!element.isConnected || element.closest(PARKED)) return false;
  const r = element.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return false;
  const slack = 0.5;
  if (
    r.left < -slack ||
    r.top < -slack ||
    r.right > view.innerWidth + slack ||
    r.bottom > view.innerHeight + slack
  ) {
    return false;
  }
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = view.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
  }
  // Something else on top of the logo (a dialog, the profile picker) means no dock.
  const hit = elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!hit && element.contains(hit);
}

export function findDockTargets(
  doc: Document,
  opts: { wordFontReady: boolean; elementFromPoint?: (x: number, y: number) => Element | null },
): DockTargets {
  const view = doc.defaultView;
  if (!view) return { mark: null, word: null, reason: "none", why: "no-window" };
  const fromPoint = opts.elementFromPoint ?? ((x: number, y: number) => doc.elementFromPoint(x, y));
  const first = (kind: "mark" | "word") =>
    [...doc.querySelectorAll(`[data-boot-dock="${kind}"]`)].find((element) =>
      usable(element, view, fromPoint),
    ) ?? null;
  const mark = first("mark");
  if (!mark) return { mark: null, word: null, reason: "none", why: "no-mark" };
  const word = first("word");
  if (!word) return { mark, word: null, reason: "mark-only", why: "no-word" };
  if (!opts.wordFontReady) return { mark, word: null, reason: "mark-only", why: "word-font" };
  // The splash lockup is boat first: a mirrored row (right to left) would fly the boat
  // through the letters, so only the mark docks there.
  if (word.getBoundingClientRect().left < mark.getBoundingClientRect().left) {
    return { mark, word: null, reason: "mark-only", why: "word-left" };
  }
  return { mark, word, reason: "ok", why: "ok" };
}

function weightRange(weight: string): [number, number] {
  const named = (value: string) =>
    value === "normal" ? 400 : value === "bold" ? 700 : Number.parseFloat(value);
  const [low, high = low] = weight.trim().split(/\s+/).map(named);
  return [low, high];
}

/** A loaded upright Fraunces face covering weight 500, so the label is drawn in Fraunces. */
export function isWordFontReady(
  fonts: Iterable<{ family: string; status: string; weight: string; style?: string }>,
): boolean {
  for (const face of fonts) {
    if (face.family.replace(/["']/g, "").trim() !== "Fraunces") continue;
    if (face.status !== "loaded" || (face.style ?? "normal") !== "normal") continue;
    const [low, high] = weightRange(face.weight);
    if (low <= 500 && 500 <= high) return true;
  }
  return false;
}
