import { type ReactNode } from "react";
import { t as translate, useT } from "@/lib/i18n";
import type { MangaChapter } from "@/lib/manga/api";
import type { MangaUpdatesInfo } from "@/lib/manga/mangaupdates";

export type Coverage = {
  start?: string;
  end?: string;
  jumpIndex?: number;
  resumeLabel?: string;
  endChapter?: number;
};

function formatChapter(num: number): string {
  return translate("Chapter {n}", { n: Number.isInteger(num) ? num : num.toFixed(1) });
}

// The text can list every season ("Vol 8, Chap 63 (S1) / Vol 21, Chap 181 Page 14 (S3)"), so the
// furthest chapter wins. A page number means the anime stopped partway through that chapter.
function animeEnding(text = ""): { chapter: number; partway: boolean } | null {
  let ending: { chapter: number; partway: boolean } | null = null;
  const pattern =
    /chap[a-z.]*\s*(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?(,?\s*(?:pages?|pg|p)\b\.?\s*\d+)?/gi;
  for (const m of text.matchAll(pattern)) {
    const chapter = parseFloat(m[2] ?? m[1]);
    if (!ending || chapter > ending.chapter) ending = { chapter, partway: !!m[3] };
  }
  return ending;
}

function resumeChapter(
  chapters: MangaChapter[],
  { chapter, partway }: { chapter: number; partway: boolean },
) {
  let index = -1;
  let best = Infinity;
  for (let i = 0; i < chapters.length; i++) {
    const raw = chapters[i].chapter;
    const num = raw == null ? NaN : parseFloat(raw);
    if (!Number.isFinite(num) || num >= best) continue;
    if (partway ? num < chapter : num <= chapter) continue;
    best = num;
    index = i;
  }
  return index < 0 ? null : { index, num: best };
}

export function coverageOf(info: MangaUpdatesInfo, chapters: MangaChapter[]): Coverage | null {
  const start = info.animeStart?.trim() || undefined;
  const end = info.animeEnd?.trim() || undefined;
  if (!start && !end) return null;
  const ending = animeEnding(end);
  if (!ending) return { start, end };
  const next = resumeChapter(chapters, ending);
  const expected = ending.partway ? ending.chapter : Math.floor(ending.chapter) + 1;
  return {
    start,
    end,
    endChapter: ending.chapter,
    jumpIndex: next?.index,
    resumeLabel: formatChapter(next ? next.num : expected),
  };
}

function strong(text: string): ReactNode {
  return <span className="font-semibold text-ink">{text}</span>;
}

export function AnimeCoverage({
  coverage,
  onReadChapter,
  className,
}: {
  coverage: Coverage;
  onReadChapter: (index: number) => void;
  className?: string;
}) {
  const t = useT();
  const { start, end, jumpIndex, resumeLabel } = coverage;
  const lead = !start
    ? t("The anime adaptation runs through ")
    : end
      ? t("The anime adaptation covers ")
      : t("The anime adaptation starts at ");
  return (
    <div className={`flex flex-col gap-3${className ? ` ${className}` : ""}`}>
      <p className="text-[14px] leading-relaxed text-ink-muted">
        {lead}
        {strong(start ?? end ?? "")}
        {start && end ? (
          <>
            {t(" through ")}
            {strong(end)}.
          </>
        ) : (
          "."
        )}
      </p>
      {resumeLabel && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-[13px] text-ink-subtle">
            {jumpIndex == null
              ? t("Pick up the manga at {label}.", { label: resumeLabel })
              : t("Pick up the manga where the anime ends.")}
          </span>
          {jumpIndex != null && (
            <button
              type="button"
              onClick={() => onReadChapter(jumpIndex)}
              className="inline-flex items-center rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-canvas transition-transform hover:scale-[1.03] active:scale-[0.97] motion-reduce:transition-none"
            >
              {t("Read {label}", { label: resumeLabel })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
