/* Strips colored-release qualifiers from a manga title.
 *
 * A colored or "official colored" release is the same work on AniList and MAL,
 * which list only the base title, so a marker like "(Color)" breaks title
 * matching for sync and Discord poster lookups. Examples removed:
 *   (color) (official colored) [Full Color] (Color Version) (Color, Volume)
 *   （Color） 【Full Color】 (Colored) (Colourised)
 *
 * Bracketed markers are removed only when the bracket contains
 * nothing but color words plus edition words/numbers. Explicit edition suffixes
 * after a dash or colon are also removed. A title that uses
 * "color" as a real word - with or without brackets, e.g. "Color" or
 * "My Color Life" - is left untouched, since the bare word is never stripped.
 */

const OPENERS = "\\(\\[\\{｛【（";
const CLOSERS = "\\)\\]\\}｝】）";
const BRACKETED = new RegExp(`[${OPENERS}]\\s*([^${CLOSERS}]*?)\\s*[${CLOSERS}]`, "g");

const COLOR_WORDS = new Set(["color", "colour", "colored", "coloured", "colorized", "colorised"]);

// Words that can accompany a color marker inside the same bracket without
// changing its meaning.
const EDITION_WORDS = new Set([
  "official",
  "full",
  "complete",
  "digital",
  "comics",
  "fan",
  "long",
  "strip",
  "webtoon",
  "version",
  "ver",
  "volume",
  "vol",
  "edition",
]);

// Require an explicit multi-word release label outside brackets, so ordinary
// titles ending in "Color" or containing a real subtitle are not truncated.
const COLOR_SUFFIX =
  /\s*(?:\s[-\u2013\u2014]\s*|:\s+)(?:digital colou?red comics|official colou?r(?:ed)?|fan colou?red|colou?red edition|long strip official colou?red)\s*$/i;

function isColorQualifier(inner: string): boolean {
  const tokens = inner
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (tokens.length === 0) return false;
  let hasColor = false;
  for (const token of tokens) {
    if (COLOR_WORDS.has(token)) {
      hasColor = true;
      continue;
    }
    if (EDITION_WORDS.has(token)) continue;
    if (/^\d+$/.test(token)) continue;
    return false;
  }
  return hasColor;
}

/** Removes color/edition qualifiers from a title, or returns it as-is. */
export function stripColorTag(title: string): string {
  if (!title) return title;
  const stripped = title
    .replace(BRACKETED, (whole, inner: string) => (isColorQualifier(inner) ? "" : whole))
    .replace(COLOR_SUFFIX, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([,;:.!?])/g, "$1")
    .replace(/[\s\-–—]+$/, "")
    .trim();
  return stripped || title;
}

/** Search query for tracker/API lookups: color/edition tags, commas and
 *  typographic apostrophes are normalized so they cannot make AniList's search
 *  miss. The stored and displayed title is never rewritten. */
export function mangaSearchTitle(title: string): string {
  return stripColorTag(title)
    .replace(/[\u2018\u2019\u02bc\u2032]/g, "'")
    .replace(/[,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Script-agnostic title key: color tag removed, case-folded, punctuation and
 *  spacing dropped while keeping every letter/number (any alphabet). */
export function mangaTitleKey(title: string): string {
  return stripColorTag(title)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

export function mangaTitlesMatch(
  query: string,
  candidate: string | null | undefined,
  altTitle?: string | null,
): boolean {
  const key = mangaTitleKey(query);
  if (!key) return false;
  return [candidate, altTitle].some((v) => !!v && mangaTitleKey(v) === key);
}
