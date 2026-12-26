import { chapterGroupKey, chapterNumberKey, resolveReaderChapters } from "./chapter-identity";
import type { MangaChapter, MangaSummary } from "./model";
import type { MangaProgressEntry } from "../manga-progress";

export type MangaTitleStatus = "reading" | "caught-up" | "completed";

/** A filtered/downloaded reader may end before the actual latest chapter. */
export type MangaCompletionContext = {
  latestGroup: string;
  publicationComplete: boolean;
};

export function mangaCompletionContext(
  chapters: MangaChapter[],
  language: string,
  metadata: Pick<MangaSummary, "status" | "lastChapter">,
  metadataComplete?: boolean,
): MangaCompletionContext | undefined {
  const latest = resolveReaderChapters(chapters.filter((c) => c.language === language)).at(-1);
  if (!latest) return undefined;
  const status = metadata.status?.trim().toLowerCase();
  const publicationComplete =
    status && status !== "unknown"
      ? /^(completed|complete|finished|finished publishing)$/.test(status)
      : metadataComplete === true;
  const expected = chapterNumberKey(metadata.lastChapter);
  const actual = chapterNumberKey(latest.chapter ?? latest.title);
  return {
    latestGroup: chapterGroupKey(latest),
    publicationComplete:
      publicationComplete &&
      (expected == null || (actual != null && Number(actual) >= Number(expected))),
  };
}

export function finishedTitleStatus(
  chapter: MangaChapter,
  context?: MangaCompletionContext,
): MangaTitleStatus | undefined {
  if (!context || chapterGroupKey(chapter) !== context.latestGroup) return undefined;
  return context.publicationComplete ? "completed" : "caught-up";
}

/** Repair legacy final-chapter entries and detect newer chapters after catching up.
 * Match the actual saved chapter, not another edition by title/number alone. */
export function reconcileTitleProgress(
  entry: MangaProgressEntry,
  chapters: MangaChapter[],
  metadata: Pick<MangaSummary, "status" | "lastChapter">,
  metadataComplete?: boolean,
  labelForChapter = (chapter: MangaChapter) => chapter.title ?? chapter.chapter ?? "",
): MangaProgressEntry | undefined {
  if (entry.manualTitleStatus || !entry.completed || entry.upNext) return undefined;
  const current = chapters.find((c) => c.id === entry.chapterId);
  if (!current) return undefined;
  const order = resolveReaderChapters(chapters.filter((c) => c.language === current.language));
  const index = order.findIndex((c) => chapterGroupKey(c) === chapterGroupKey(current));
  if (index < 0) return undefined;
  const next = order[index + 1];
  if (next) {
    return {
      ...entry,
      chapterId: next.id,
      chapterNumber: next.chapter,
      chapterLabel: labelForChapter(next),
      page: 0,
      totalPages: 0,
      scroll: undefined,
      fraction: undefined,
      completed: false,
      upNext: true,
      titleStatus: undefined,
      updatedAt: Date.now(),
    };
  }
  const titleStatus = finishedTitleStatus(
    current,
    mangaCompletionContext(chapters, current.language, metadata, metadataComplete),
  );
  // Do not downgrade a known completed publication if metadata is temporarily missing.
  if (
    !titleStatus ||
    entry.titleStatus === titleStatus ||
    (entry.titleStatus === "completed" &&
      titleStatus === "caught-up" &&
      !metadata.status &&
      metadataComplete == null)
  )
    return undefined;
  return { ...entry, titleStatus, updatedAt: Date.now() };
}
