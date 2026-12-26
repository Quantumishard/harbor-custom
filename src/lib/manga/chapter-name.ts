/* Chapter names worth showing alongside the chapter number.
 *
 * Providers put everything from "Vol.01 Ch.011" and "Episode 1" to a real title
 * like "Soft & Wet Part 1" in MangaChapter.title. Only the latter adds
 * information beyond the chapter number already shown in the reader and RPC.
 */
import { mangaTitleKey, stripColorTag } from "./title";

const LEADING_LABEL =
  /^(?:(?:vol(?:ume)?|ch(?:ap(?:ter)?)?|ep(?:isode)?|no)\.?\s*\d+(?:[.,]\d+)?|#\s*\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(?:[\s:·|–—\-/]+|$)/i;
const LABEL_ONLY = /^(?:(?:vol(?:ume)?|ch(?:ap(?:ter)?)?|ep(?:isode)?|no)\.?|one-?shot)$/i;
const ORDINAL_ONLY = /^\d+(?:st|nd|rd|th)$/i;

/** Returns the chapter's own name, or undefined when it is only a label/number
 *  or just repeats the manga title. */
export function meaningfulChapterTitle(
  title?: string | null,
  mangaTitle?: string | null,
): string | undefined {
  let rest = stripColorTag(title ?? "").trim();
  if (!rest || LABEL_ONLY.test(rest)) return undefined;
  let prev: string;
  do {
    prev = rest;
    rest = rest.replace(LEADING_LABEL, "").trim();
  } while (rest !== prev);
  rest = rest.replace(/^[\s:·|–—\-/]+|[\s:·|–—\-/]+$/gu, "").trim();
  if (/^[([{].*[)\]}]$/.test(rest)) rest = rest.slice(1, -1).trim();
  // Some sources put a decorative diamond in the middle of a chapter title.
  rest = rest
    .replace(/[◆◇♦■□▪▫★☆•●○◦]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (ORDINAL_ONLY.test(rest.replace(/[\s.…]+$/g, ""))) return undefined;
  const letters = Array.from(rest).filter((c) => /\p{L}/u.test(c)).length;
  if (letters < 2) return undefined;
  if (mangaTitle && mangaTitleKey(rest) === mangaTitleKey(mangaTitle)) return undefined;
  return rest;
}
