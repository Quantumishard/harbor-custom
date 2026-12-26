import { mangaUpdatesById, mangaUpdatesFor, type MangaUpdatesInfo } from "./mangaupdates";
import type { MangaSummary } from "./model";
import { setItemWithRecovery } from "@/lib/storage-recovery";

const KEY = "harbor.manga.shared-titles.v1";
const seeds = new Map<string, { title: string; cover?: string }>();
let hydrated = false;
export const isPortableMangaId = (id: string) =>
  /^(mangaupdates:\d+|manga-share:[a-f0-9]+)$/.test(id);
export const mangaName = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function rememberMangaShare(id: string, title: string, cover?: string) {
  if (!isPortableMangaId(id) || !title.trim()) return;
  seedFor(id);
  seeds.delete(id);
  seeds.set(id, { title: title.trim(), cover });
  if (seeds.size > 200) seeds.delete(seeds.keys().next().value!);
  setItemWithRecovery(KEY, JSON.stringify([...seeds]));
}

function seedFor(id: string) {
  if (!hydrated) {
    hydrated = true;
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      if (Array.isArray(stored))
        for (const row of stored.slice(-200)) {
          if (
            Array.isArray(row) &&
            typeof row[0] === "string" &&
            isPortableMangaId(row[0]) &&
            typeof row[1]?.title === "string"
          )
            seeds.set(row[0], row[1]);
        }
    } catch {
      /* A shared title still resolves by its MangaUpdates ID. */
    }
  }
  return seeds.get(id);
}

export async function portableMangaReference(title: string, cover?: string): Promise<string> {
  const info = await mangaUpdatesFor(title, { exact: true });
  // The fallback only identifies the sender's caption; it never claims a catalogue match.
  let hash = 14695981039346656037n;
  for (const byte of new TextEncoder().encode(JSON.stringify([mangaName(title), cover ?? ""])))
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  const id = info ? "mangaupdates:" + info.seriesId : "manga-share:" + hash.toString(16);
  rememberMangaShare(id, title, cover);
  return id;
}

export async function portableMangaInfo(id: string): Promise<MangaUpdatesInfo | null> {
  if (id.startsWith("mangaupdates:")) return mangaUpdatesById(Number(id.slice(13)));
  const seed = seedFor(id);
  return seed ? mangaUpdatesFor(seed.title, { exact: true }) : null;
}

export async function portableMangaDetail(id: string): Promise<MangaSummary | null> {
  const info = await portableMangaInfo(id);
  const seed = seedFor(id);
  if (!info && !seed) return null;
  return {
    id,
    title:
      seed &&
      (!info ||
        [info.title, ...info.altTitles].some((name) => mangaName(name) === mangaName(seed.title)))
        ? seed.title
        : info!.title,
    altTitle: info?.title,
    cover: info?.image || seed?.cover,
    description: info?.description,
    year: /^\d{4}$/.test(info?.year ?? "") ? Number(info!.year) : undefined,
    status:
      info?.completed === true ? "completed" : info?.completed === false ? "ongoing" : undefined,
    author: info?.authors.map((author) => author.name).join(", "),
    lastChapter:
      info?.latestChapter && info.latestChapter > 0 ? String(info.latestChapter) : undefined,
  };
}
