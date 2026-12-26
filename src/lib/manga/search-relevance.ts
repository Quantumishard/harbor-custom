import type { MangaSummary } from "./model";

function normalized(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function distance(a: string, b: string): number {
  const x = Array.from(a),
    y = Array.from(b);
  if (Math.abs(x.length - y.length) > 2 || x.length > 96 || y.length > 96) return 3;
  let previous = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(
        row[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1),
      );
    }
    previous = row;
  }
  return previous[y.length];
}

export function mangaSearchScore(
  item: Pick<MangaSummary, "title" | "altTitle">,
  query: string,
): number {
  const q = normalized(query);
  if (!q) return 0;
  const compact = q.replace(/ /g, "");
  const score = (name: string) => {
    const n = normalized(name);
    if (!n) return 0;
    const c = n.replace(/ /g, "");
    if (c === compact) return 100;
    if (n.startsWith(q + " ")) return 80;
    if (n.includes(q) || c.includes(compact)) return 60;
    const words = q.split(" ");
    const tokens = new Set(n.split(" "));
    if (words.length > 1 && words.every((word) => tokens.has(word))) return 50;
    if (compact.length >= 5) {
      const d = distance(c, compact);
      if (d <= (compact.length >= 10 ? 2 : 1)) return 45 - d;
    }
    return 0;
  };
  return Math.max(score(item.title), score(item.altTitle ?? ""));
}

/** Keep distinct releases; only sort within a single source. */
export function rankMangaSearch<T extends Pick<MangaSummary, "title" | "altTitle">>(
  items: readonly T[],
  query: string,
): T[] {
  return items
    .map((item, index) => ({ item, index, score: mangaSearchScore(item, query) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((x) => x.item);
}
