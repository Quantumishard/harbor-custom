import { chapterGroupKey, chapterSourceIdFromId, resolveReaderChapters } from "./chapter-identity";
import type { MangaChapter } from "./model";
import {
  listMangaProgress,
  recordMangaChaptersRead,
  updateMangaTitleProgress,
  type MangaProgressEntry,
} from "../manga-progress";

export function readThroughPlan(chapters: MangaChapter[], target: MangaChapter) {
  const pool = chapters.filter(
    (c) =>
      c.language === target.language &&
      chapterSourceIdFromId(c.id) === chapterSourceIdFromId(target.id),
  );
  if (!pool.some((c) => c.id === target.id)) return undefined;
  const order = resolveReaderChapters(pool);
  const index = order.findIndex((c) => chapterGroupKey(c) === chapterGroupKey(target));
  if (index < 0) return undefined;
  const groups = new Set(order.slice(0, index + 1).map(chapterGroupKey));
  const ids = pool.filter((c) => groups.has(chapterGroupKey(c))).map((c) => c.id);
  return { ids, pool, next: order[index + 1] };
}

export function markMangaReadThrough(
  pid: string,
  manga: Pick<MangaProgressEntry, "id" | "title" | "cover" | "sourceId">,
  chapters: MangaChapter[],
  target: MangaChapter,
  label: (chapter: MangaChapter) => string,
): boolean {
  const plan = readThroughPlan(chapters, target);
  if (!plan || !manga.id || !manga.title) return false;
  const previous = listMangaProgress(pid).find((e) => e.id === manga.id);
  const preserve =
    previous &&
    (previous.titleStatus === "completed" ||
      (!!previous.chapterId && !plan.ids.includes(previous.chapterId)));
  if (!recordMangaChaptersRead(pid, manga.id, plan.ids)) return false;
  if (preserve) return true;
  // Match the ordinary reader: next unread chapter becomes Up Next. When
  // there is no next chapter, the details page determines the title status.
  const next = plan.next;
  updateMangaTitleProgress(pid, {
    ...manga,
    chapterId: (next ?? target).id,
    chapterNumber: (next ?? target).chapter,
    chapterLabel: label(next ?? target),
    page: next ? 0 : Math.max(0, target.pages),
    totalPages: next ? 0 : Math.max(0, target.pages),
    completed: !next,
    upNext: !!next,
    updatedAt: Date.now(),
  });
  return true;
}
