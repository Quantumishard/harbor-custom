import { useCallback, useEffect, useRef, useState } from "react";
import {
  FolderOpen,
  Image,
  RefreshCw,
  Trash2,
  X,
  ZoomIn,
  LoaderCircle,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  CopyMinus,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import { advanceFocus, getFocusable, moveFocus } from "@/lib/keyboard-navigation";
import { TvMenuKeys } from "@/components/tv-modal-close";
import { emitListToast } from "@/components/lists/list-toast";
import {
  cleanUpOriginalPages,
  duplicateOriginals,
  matchingEnhancedPages,
} from "@/lib/manga/individual-page-retention";
import { useContextTarget } from "@/lib/context-menu";
import {
  DownloadUpscaleChoice,
  savedPageTargets,
  useQueueDownloadUpscale,
} from "./download-upscale-actions";
import {
  defaultMangaDownloadDir,
  useMangaDownloadDir,
  subscribeIndividualPageDownloads,
} from "@/lib/manga-downloads";
import {
  adjacentIndividualPage,
  listIndividualPages,
  deleteIndividualPage,
  type IndividualPage,
  type IndividualPageGroup,
} from "@/lib/manga/individual-pages";

type CleanupTarget = { group: IndividualPageGroup; pages: IndividualPage[] };

export function CleanupConfirmation({
  targets,
  onClose,
  onComplete,
}: {
  targets: CleanupTarget[];
  onClose: () => void;
  onComplete: () => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const count = targets.reduce((n, target) => n + target.pages.length, 0);
  return (
    <dialog
      ref={ref}
      role="dialog"
      aria-modal="true"
      data-tv-focus-scope
      aria-label={t("Clean up originals")}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className="fixed inset-0 m-auto w-[min(440px,calc(100vw-2rem))] rounded-2xl border border-edge-soft bg-canvas p-5 text-ink shadow-2xl backdrop:bg-black/65"
    >
      <TvMenuKeys onClose={() => !busy && onClose()} />
      <h2 className="text-lg font-semibold">{t("Clean up originals")}</h2>
      <p className="mt-2 text-sm text-ink-muted">
        {t(
          "Remove up to {n} original individual pages that have valid enhanced copies. This permanently deletes the originals, but keeps all enhanced versions and full chapters.",
          { n: count },
        )}
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          className="rounded-lg px-4 py-2 text-sm text-ink-muted hover:bg-elevated"
          onClick={onClose}
        >
          {t("Cancel")}
        </button>
        <button
          type="button"
          disabled={busy}
          className="flex items-center gap-2 rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          onClick={() => {
            setBusy(true);
            void (async () => {
              let removed = 0,
                kept = 0;
              for (const target of targets) {
                const result = await cleanUpOriginalPages(target.group, target.pages);
                removed += result.removed;
                kept += result.kept;
              }
              emitListToast(
                t("Removed {n} originals; kept {kept} unverified originals.", { n: removed, kept }),
              );
              onComplete();
            })().catch(() => {
              emitListToast(t("Could not clean up originals"), "error");
              onComplete();
            });
          }}
        >
          {busy && <LoaderCircle size={16} className="animate-spin" />}
          {t("Clean up originals")}
        </button>
      </div>
    </dialog>
  );
}

const ARROWS: Record<string, "left" | "right" | "up" | "down" | undefined> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

type Selection = { group: IndividualPageGroup; page: IndividualPage };
const iconButton =
  "grid h-9 w-9 place-items-center rounded-lg text-ink-muted hover:bg-elevated hover:text-ink disabled:opacity-40";
export function Preview({
  selection,
  onClose,
  onDelete,
  onReveal,
  onNavigate,
}: {
  selection: Selection;
  onClose: () => void;
  onDelete: () => Promise<void>;
  onReveal: () => void;
  onNavigate: (direction: -1 | 1) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const imageScroll = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const canNavigate = selection.group.pages.length > 1 && !busy && !confirm;
  const index = selection.group.pages.findIndex((page) => page.path === selection.page.path);
  const back = () => {
    if (busy) return;
    if (confirm) setConfirm(false);
    else onClose();
  };
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => {
    imageScroll.current?.scrollTo({ top: 0, left: 0 });
  }, [selection.page.path]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const dialog = ref.current;
      if (
        !dialog?.open ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.isComposing
      )
        return;
      const dir = ARROWS[event.key];
      if (!dir && event.key !== "Escape") return;
      // A nested selector owns its own keyboard interaction.
      if (
        dialog.querySelector("[data-dropdown-menu]") ||
        document.querySelector("[data-harbor-context-layer]")
      )
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest('input,textarea,select,[role="listbox"],[role="menu"]'))
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!dir) backRef.current();
      else if (canNavigate && dir === "left") onNavigate(-1);
      else if (canNavigate && dir === "right") onNavigate(1);
      else if (!canNavigate) moveFocus(dir, false);
      else {
        // Left and right turn the page, so up and down go along the row of buttons.
        const buttons = getFocusable(dialog);
        const at = buttons.indexOf(document.activeElement as HTMLElement);
        const next = buttons[Math.max(0, at + (dir === "down" ? 1 : -1))];
        if (next) advanceFocus(next);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [canNavigate, onNavigate]);
  return (
    <dialog
      ref={ref}
      role="dialog"
      aria-modal="true"
      data-tv-focus-scope
      data-harbor-image-viewer
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      aria-label={t("Page preview")}
      className="fixed inset-0 m-auto max-h-[92vh] w-[min(900px,calc(100vw-2rem))] max-w-none overflow-hidden rounded-2xl border border-edge-soft bg-canvas p-0 text-ink shadow-2xl backdrop:bg-black/75"
    >
      <TvMenuKeys onClose={back} />
      <div className="flex max-h-[92vh] flex-col">
        <div className="flex shrink-0 items-center gap-3 border-b border-edge-soft px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{selection.group.title}</p>
            <p className="truncate text-xs text-ink-muted">{selection.page.name}</p>
          </div>
          {selection.group.pages.length > 1 && (
            <div className="flex shrink-0 items-center gap-1" dir="ltr">
              <button
                type="button"
                aria-label={t("Previous page")}
                title={t("Previous page")}
                className={iconButton}
                disabled={!canNavigate}
                onClick={() => onNavigate(-1)}
              >
                <ChevronLeft size={19} />
              </button>
              <span aria-live="polite" className="text-xs tabular-nums text-ink-muted">
                {index + 1}/{selection.group.pages.length}
              </span>
              <button
                type="button"
                aria-label={t("Next page")}
                title={t("Next page")}
                className={iconButton}
                disabled={!canNavigate}
                onClick={() => onNavigate(1)}
              >
                <ChevronRight size={19} />
              </button>
            </div>
          )}
          <DownloadUpscaleChoice
            label={t("Upscale page")}
            targets={savedPageTargets(selection.group, [selection.page])}
            compact
          />
          <button
            type="button"
            className={iconButton}
            aria-label={t("Show in folder")}
            title={t("Show in folder")}
            onClick={onReveal}
          >
            <FolderOpen size={18} />
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label={t("Delete page")}
            title={t("Delete page")}
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            <Trash2 size={17} />
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label={t("Close")}
            disabled={busy}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {confirm && (
          <div
            data-tv-focus-scope
            className="flex flex-wrap items-center gap-3 border-b border-edge-soft bg-danger/5 px-4 py-3"
          >
            <TvMenuKeys onClose={back} />
            <span className="min-w-0 flex-1 text-sm">
              {t("Delete this saved page from your computer?")}
            </span>
            <button
              type="button"
              disabled={busy}
              className="rounded-lg px-3 py-2 text-sm text-ink-muted"
              onClick={() => setConfirm(false)}
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              disabled={busy}
              className="rounded-lg bg-danger px-3 py-2 text-sm font-semibold text-white"
              onClick={() => {
                setBusy(true);
                setError(false);
                void onDelete().catch(() => {
                  setError(true);
                  setBusy(false);
                });
              }}
            >
              {t("Delete")}
            </button>
            {error && (
              <p role="alert" className="w-full text-sm text-danger">
                {t("Could not delete page")}
              </p>
            )}
          </div>
        )}
        <div ref={imageScroll} className="min-h-0 flex-1 overflow-auto bg-black/20 p-3">
          <img
            src={selection.page.imageUrl}
            alt={selection.page.name}
            className="mx-auto block h-auto max-h-[76vh] max-w-full object-contain"
            draggable={false}
          />
        </div>
      </div>
    </dialog>
  );
}
function SavedPageCard({
  group,
  page,
  onPreview,
  onCleanup,
}: {
  group: IndividualPageGroup;
  page: IndividualPage;
  onPreview: () => void;
  onCleanup: () => void;
}) {
  const t = useT();
  const enqueue = useQueueDownloadUpscale();
  const targets = savedPageTargets(group, [page]);
  const contextRef = useContextTarget<HTMLButtonElement>(() => ({
    kind: "actions",
    id: `saved-manga-page:${page.path}`,
    label: page.name,
    actions: () => [
      {
        id: `preview:${page.path}`,
        label: t("Page preview"),
        icon: <ZoomIn size={16} />,
        run: onPreview,
      },
      ...(targets.length
        ? [
            {
              id: `upscale:${page.path}`,
              label: t("Upscale page"),
              icon: <Sparkles size={16} />,
              children: (["adaptive", "fast", "best"] as const).map((quality) => ({
                id: `upscale:${quality}:${page.path}`,
                label: t(
                  quality === "adaptive" ? "Adaptive" : quality === "fast" ? "Fast" : "Best",
                ),
                run: () => enqueue(targets, quality),
              })),
            },
          ]
        : []),
      ...(matchingEnhancedPages(group, page).length
        ? [
            {
              id: `cleanup:${page.path}`,
              label: t("Clean up originals"),
              icon: <CopyMinus size={16} />,
              run: onCleanup,
            },
          ]
        : []),
    ],
  }));
  return (
    <button
      type="button"
      ref={contextRef}
      onClick={onPreview}
      title={page.name}
      className="group overflow-hidden rounded-xl border border-edge-soft bg-canvas/50 text-start transition-colors hover:border-accent/60"
    >
      <div className="relative aspect-[3/4] overflow-hidden bg-black/10">
        <img
          src={page.imageUrl}
          alt={page.name}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-contain"
          draggable={false}
        />
        <span className="absolute end-2 top-2 rounded-md bg-black/65 px-1.5 py-1 text-[10px] font-semibold text-white">
          {t(page.quality === "original" ? "Original" : page.quality === "best" ? "Best" : "Fast")}
        </span>
        <span className="absolute bottom-2 end-2 rounded-md bg-black/65 p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100">
          <ZoomIn size={15} />
        </span>
      </div>
      <div className="px-3 py-2">
        <p className="truncate text-xs font-semibold text-ink">
          {t("Chapter {n}", { n: page.chapter })}
        </p>
        <p className="text-xs text-ink-muted">{t("Page {n}", { n: page.page })}</p>
      </div>
    </button>
  );
}
export function MangaIndividualPages() {
  const t = useT();
  const custom = useMangaDownloadDir();
  const [groups, setGroups] = useState<IndividualPageGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [cleanup, setCleanup] = useState<CleanupTarget[] | null>(null);
  const sequence = useRef(0);
  const mounted = useRef(false);
  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    setLoading(true);
    setError(false);
    try {
      const fallback = await defaultMangaDownloadDir();
      const next = await listIndividualPages([custom || fallback, fallback]);
      if (mounted.current && id === sequence.current) {
        setGroups(next);
        setSelection((current) => {
          if (!current) return null;
          const group = next.find((g) => g.path === current.group.path);
          const page =
            group?.pages.find((p) => p.path === current.page.path) ??
            (group
              ? (matchingEnhancedPages(group, current.page).find((p) => p.quality === "best") ??
                matchingEnhancedPages(group, current.page)[0])
              : undefined);
          return group && page ? { group, page } : null;
        });
      }
    } catch {
      if (mounted.current && id === sequence.current) setError(true);
    } finally {
      if (mounted.current && id === sequence.current) setLoading(false);
    }
  }, [custom]);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    const unsubscribe = subscribeIndividualPageDownloads(() => void refresh());
    const focus = () => void refresh();
    window.addEventListener("focus", focus);
    return () => {
      mounted.current = false;
      sequence.current++;
      unsubscribe();
      window.removeEventListener("focus", focus);
    };
  }, [refresh]);
  const navigatePreview = useCallback((direction: -1 | 1) => {
    setSelection((current) => {
      if (!current) return null;
      const page = adjacentIndividualPage(current.group, current.page.path, direction);
      return page ? { group: current.group, page } : current;
    });
  }, []);
  const reveal = async (path: string) => {
    try {
      const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
      await revealItemInDir(path);
    } catch {
      setError(true);
    }
  };
  const count = groups.reduce((n, g) => n + g.pages.length, 0);
  const duplicateGroups = groups
    .map((group) => ({ group, pages: duplicateOriginals(group) }))
    .filter((target) => target.pages.length);
  return (
    <section aria-label={t("Individual pages")} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-ink">
            {t("Individual pages")}{" "}
            <span className="text-sm font-normal text-ink-muted">({count})</span>
          </h2>
          <p className="text-sm text-ink-muted">
            {t("Pages saved on this computer. Phone downloads are stored on your phone.")}
          </p>
        </div>
        {duplicateGroups.length > 0 && (
          <button
            type="button"
            className="flex h-9 items-center gap-2 rounded-lg bg-elevated px-3 text-sm text-ink-muted hover:text-ink"
            onClick={() => setCleanup(duplicateGroups)}
          >
            <CopyMinus size={16} />
            {t("Clean up originals")}
          </button>
        )}
        <DownloadUpscaleChoice
          label={t("Upscale all pages")}
          targets={groups.flatMap((group) => savedPageTargets(group))}
        />
        <button
          type="button"
          className={iconButton}
          aria-label={t("Refresh")}
          title={t("Refresh")}
          onClick={() => void refresh()}
        >
          {loading ? <LoaderCircle size={18} className="animate-spin" /> : <RefreshCw size={18} />}
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-danger/30 p-3 text-sm text-danger">
          {t("Could not load or access some saved pages. Try refreshing.")}
        </p>
      )}
      {!groups.length && !loading && !error && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-edge-soft bg-surface/40 px-6 py-16 text-center">
          <Image size={30} className="text-ink-muted" />
          <p className="font-medium text-ink">{t("No individual pages yet")}</p>
          <p className="max-w-sm text-sm text-ink-muted">
            {t("Save a single page in the manga reader to see it here.")}
          </p>
        </div>
      )}
      {groups.map((group) => (
        <div
          key={group.path}
          className="overflow-hidden rounded-2xl border border-edge-soft bg-surface/40"
        >
          <div className="flex items-center gap-3 border-b border-edge-soft px-5 py-3">
            <div className="min-w-0 flex-1">
              <h3 className="truncate font-semibold text-ink">{group.title}</h3>
              <p className="text-xs text-ink-muted">{t("{n} pages", { n: group.pages.length })}</p>
            </div>
            {duplicateGroups.some((target) => target.group.path === group.path) && (
              <button
                type="button"
                className={iconButton}
                aria-label={t("Clean up originals")}
                title={t("Clean up originals")}
                onClick={() => setCleanup([{ group, pages: duplicateOriginals(group) }])}
              >
                <CopyMinus size={18} />
              </button>
            )}
            <DownloadUpscaleChoice
              label={t("Upscale all pages")}
              targets={savedPageTargets(group)}
            />
            <button
              type="button"
              className={iconButton}
              aria-label={t("Show in folder")}
              title={t("Show in folder")}
              onClick={() => void reveal(group.path)}
            >
              <FolderOpen size={18} />
            </button>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-3 p-4">
            {group.pages.map((page) => (
              <SavedPageCard
                key={page.path}
                group={group}
                page={page}
                onPreview={() => setSelection({ group, page })}
                onCleanup={() => setCleanup([{ group, pages: [page] }])}
              />
            ))}
          </div>
        </div>
      ))}
      {cleanup && (
        <CleanupConfirmation
          targets={cleanup}
          onClose={() => setCleanup(null)}
          onComplete={() => {
            setCleanup(null);
            void refresh();
          }}
        />
      )}
      {selection && (
        <Preview
          key={selection.group.path}
          selection={selection}
          onNavigate={navigatePreview}
          onClose={() => setSelection(null)}
          onReveal={() => void reveal(selection.page.path)}
          onDelete={async () => {
            await deleteIndividualPage(selection.group, selection.page);
            setSelection(null);
            void refresh();
          }}
        />
      )}
    </section>
  );
}
