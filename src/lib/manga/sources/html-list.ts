import type { HtmlSelectorSet } from "./html";
import type { MangaSummary } from "@/lib/manga/types";

export function readField(
  spec: string | undefined,
  read: (selector: string, attribute?: string) => string | null | undefined,
) {
  if (spec == null) return undefined;
  for (const alt of spec.split("|")) {
    const [sel, attr] = alt.split("@");
    const clean = read(sel.trim(), attr?.trim())?.replace(/\s+/g, " ").trim();
    if (clean) return clean;
  }
  return undefined;
}

export function extractHtmlList<T>(
  list: HtmlSelectorSet,
  elements: Iterable<T>,
  pick: (el: T, spec?: string) => string | undefined,
) {
  let count = 0;
  const items: MangaSummary[] = [];
  for (const el of elements) {
    count++;
    const id = pick(el, list.link);
    if (!id) continue;
    const title = pick(el, list.title) ?? pick(el, list.link.split("@")[0].trim()) ?? id;
    items.push({ id, title, cover: pick(el, list.cover) });
  }
  return { count, items };
}

export type ListResult = ReturnType<typeof extractHtmlList>;
export type ListRequest = { html: string; list: HtmlSelectorSet };
