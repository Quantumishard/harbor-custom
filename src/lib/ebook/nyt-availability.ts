import { searchSourceEBooks } from "./providers";
import type { EBook } from "./api";
import type { NytBook } from "./nyt";
import { recentFailures } from "@/lib/recent-failures";

export type NytMatch = { state: "unknown" | "checking" | "found" | "missing"; ebook?: EBook };

const cache = new Map<string, NytMatch>();
/** Books that are missing only because a source did not answer. */
const unsure = new Set<string>();
const failures = recentFailures();
const listeners = new Set<() => void>();
let version = 0;

function emit(): void {
  version += 1;
  listeners.forEach((l) => l());
}

export function subscribeNytAvailability(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function nytAvailabilityVersion(): number {
  return version;
}

export function nytBookKey(book: NytBook): string {
  return `${normalize(book.title)}|${normalize(book.author)}`;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function surname(author: string): string {
  const cleaned = normalize(author).split(" and ")[0] ?? "";
  const parts = cleaned.split(" ").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : "";
}

function titleMatches(want: string, got: string): boolean {
  if (!want || !got) return false;
  if (want === got) return true;
  const shorter = want.length <= got.length ? want : got;
  const longer = want.length <= got.length ? got : want;
  if (longer.startsWith(shorter) && shorter.length >= 6) return true;
  return false;
}

function authorMatches(book: NytBook, candidate: EBook): boolean {
  const last = surname(book.author);
  if (!last) return true;
  return candidate.authors.some((a) => normalize(a).split(" ").includes(last));
}

export function readNytMatch(book: NytBook): NytMatch {
  return cache.get(nytBookKey(book)) ?? { state: "unknown" };
}

export async function resolveNytBook(book: NytBook): Promise<NytMatch> {
  const key = nytBookKey(book);
  const existing = cache.get(key);
  const again = existing?.state === "missing" && unsure.has(key) && !failures.has(key);
  if (existing && existing.state !== "unknown" && !again) return existing;
  unsure.delete(key);
  cache.set(key, { state: "checking" });
  emit();
  let result: NytMatch = { state: "missing" };
  try {
    let answered = true;
    const onUnanswered = () => (answered = false);
    const hits = await searchSourceEBooks(book.title, undefined, 0, { onUnanswered });
    const wantTitle = normalize(book.title);
    const match = hits.find(
      (hit) => titleMatches(wantTitle, normalize(hit.title)) && authorMatches(book, hit),
    );
    if (match) result = { state: "found", ebook: match };
    else if (!answered) {
      unsure.add(key);
      failures.add(key);
    }
  } catch {
    result = { state: "unknown" };
  }
  cache.set(key, result);
  emit();
  return result;
}

export async function resolveNytBooks(books: NytBook[]): Promise<void> {
  for (const book of books) await resolveNytBook(book);
}
