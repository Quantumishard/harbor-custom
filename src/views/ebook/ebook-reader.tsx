import { useEffect, type Dispatch, type SetStateAction } from "react";
import type { PdfViewSettings } from "@/lib/ebook/pdf-view-settings";
import type { EBookChapter, EBookChapterContent } from "@/lib/ebook/providers";
import { useT } from "@/lib/i18n";
import { useProfiles } from "@/lib/profiles";
import { useStateOf } from "@/lib/use-state-of";
import { useView } from "@/lib/view";
import { HarborReader, type EBookReaderVolume } from "./harbor-reader";

function textDirection(text: string): "ltr" | "rtl" {
  const rtl = text.match(/[\u0600-\u06ff\u0750-\u077f]/g)?.length ?? 0;
  const ltr = text.match(/[A-Za-z]/g)?.length ?? 0;
  return rtl > ltr ? "rtl" : "ltr";
}

export function EBookReader({
  bookId,
  bookTitle,
  bookCover,
  internalCover,
  chapter,
  savedChapters,
  content,
  error,
  volumes,
  onSelectChapter,
  pdfView,
  onPdfViewChange,
  onClose,
}: {
  bookId: string;
  bookTitle: string;
  bookCover?: string;
  internalCover?: string;
  chapter: EBookChapter;
  savedChapters?: EBookChapter[];
  content: EBookChapterContent | null;
  error?: string;
  volumes: EBookReaderVolume[];
  onSelectChapter: (chapter: EBookChapter) => void;
  pdfView: PdfViewSettings;
  onPdfViewChange: Dispatch<SetStateAction<PdfViewSettings>>;
  onClose: () => void;
}) {
  const t = useT();
  const { activeId } = useProfiles();
  const { topKind, setChromeHidden } = useView();
  const profile = activeId ?? "default";
  // The inner reader only mounts once the chapter has finished loading.
  const [openedBy] = useStateOf(chapter.id, profile);
  const direction = textDirection(content?.text ?? "");

  useEffect(() => {
    if (topKind !== "ebook") return;
    setChromeHidden(true);
    return () => setChromeHidden(false);
  }, [topKind, setChromeHidden]);

  if (!content || error) {
    return (
      <div className="fixed inset-0 z-[90] grid place-items-center bg-[#0b0b0d] text-ink">
        <div className="text-center">
          <p className={error ? "text-red-400" : "text-ink-muted"}>
            {error ?? t("Loading chapter…")}
          </p>
          {error && (
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-xl bg-raised px-4 py-2 text-sm"
            >
              {t("Close reader")}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <HarborReader
      profile={profile}
      openedBy={openedBy}
      bookId={bookId}
      bookTitle={bookTitle}
      bookCover={bookCover}
      internalCover={internalCover}
      chapter={chapter}
      savedChapters={savedChapters}
      content={content}
      direction={direction}
      volumes={volumes}
      onSelectChapter={onSelectChapter}
      pdfView={pdfView}
      onPdfViewChange={onPdfViewChange}
      onClose={onClose}
    />
  );
}
