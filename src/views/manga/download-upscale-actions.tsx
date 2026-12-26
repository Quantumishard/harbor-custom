import { Sparkles, Zap, WandSparkles } from "lucide-react";
import { Dropdown } from "@/components/dropdown";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { emitListToast } from "@/components/lists/list-toast";
import { enqueueUpscaleJobs } from "@/lib/manga/upscale/queue";
import type { UpscaleJobInput } from "@/lib/manga/upscale/queue-core";
import type { RequestedUpscaleQuality } from "@/lib/manga/upscale/export-page";
import type { IndividualPageGroup } from "@/lib/manga/individual-pages";
import type { MangaDownloadGroup } from "@/lib/manga-downloads";

type JobTarget = Omit<UpscaleJobInput, "quality" | "autoDownload">;
export function savedPageTargets(group: IndividualPageGroup, pages = group.pages): JobTarget[] {
  return pages
    .filter((p) => p.quality === "original")
    .map((page) => ({
      mangaId: group.path,
      chapterId: page.name,
      title: group.title,
      chapter: page.chapter,
      offlineOnly: true,
      individualPage: {
        root: group.root,
        mangaFolder: group.mangaFolder,
        name: page.name,
        page: page.page,
      },
    }));
}
export function savedChapterTargets(group: MangaDownloadGroup, chapterId?: string): JobTarget[] {
  return group.chapters
    .filter(
      (c) =>
        (!chapterId || c.chapterId === chapterId) &&
        (!c.rec || c.rec.status === "done") &&
        c.files.length > 0,
    )
    .map((c) => ({
      mangaId: group.key,
      chapterId: c.chapterId,
      title: group.title,
      chapter: c.chapterRaw,
      offlineOnly: true,
    }));
}
export function useQueueDownloadUpscale() {
  const { settings } = useSettings();
  const t = useT();
  return (targets: readonly JobTarget[], quality: RequestedUpscaleQuality) => {
    if (!targets.length) return;
    enqueueUpscaleJobs(
      targets.map((target) => ({
        ...target,
        quality,
        autoDownload: settings.mangaUpscaleAutoDownload,
        keepUpscaledOnly: target.individualPage ? settings.mangaKeepUpscaledOnly : undefined,
      })),
    );
    emitListToast(t("Added to upscaling queue"));
  };
}
export function DownloadUpscaleChoice({
  label,
  targets,
  compact = false,
}: {
  label: string;
  targets: readonly JobTarget[];
  compact?: boolean;
}) {
  const t = useT();
  const enqueue = useQueueDownloadUpscale();
  if (!targets.length) return null;
  return (
    <Dropdown
      value=""
      ariaLabel={label}
      placeholder={label}
      size={compact ? "xs" : "sm"}
      className="shrink-0"
      options={[
        { value: "adaptive", label: t("Adaptive"), left: <WandSparkles size={15} /> },
        { value: "fast", label: t("Fast"), left: <Zap size={15} /> },
        { value: "best", label: t("Best"), left: <Sparkles size={15} /> },
      ]}
      onChange={(q) => {
        if (q !== "fast" && q !== "best" && q !== "adaptive") return;
        try {
          enqueue(targets, q);
        } catch {
          emitListToast(t("Could not save upscaling queue"), "error");
        }
      }}
    />
  );
}
