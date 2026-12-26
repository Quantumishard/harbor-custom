import { TvMenuKeys } from "@/components/tv-modal-close";
import { ArrowDownToLine, Check, MoreHorizontal, RotateCw, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Meta } from "@/lib/cinemeta";
import { activeDownloadFor, cancelDownload, useDownloads } from "@/lib/download/downloads-store";
import { useView } from "@/lib/view";
import { isTvBuild } from "@/lib/platform";
import { useT } from "@/lib/i18n";
import { AnchoredMenu } from "@/components/anchored-menu";
import { AddToListMenu } from "@/components/lists/add-to-list-menu";
import { HoverTooltip } from "@/components/hover-tooltip";
import type { ListItemInput } from "@/lib/custom-lists";
import {
  AnilistMenuItems,
  MalMenuItems,
  PmdbMenuItems,
  SimklMenuItems,
  TraktMenuItems,
} from "./overflow-sync-items";
import { UiIcon } from "@/components/ui-icon";

const CIRCLES_SAVED_ESTIMATE = 132;

export function useHeroActionOverflow(rowRef: RefObject<HTMLDivElement | null>, deps: unknown[]) {
  const [stage, setStage] = useState(0);
  const stageRef = useRef(0);
  const widthsRef = useRef<[number, number]>([0, 0]);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const section = row.closest("section");
    const measure = () => {
      const r = rowRef.current;
      const sec = r?.closest("section");
      if (!r || !sec) return;
      const rowRect = r.getBoundingClientRect();
      const secRect = sec.getBoundingClientRect();
      const available = secRect.right - 40 - rowRect.left - 16;
      const cur = stageRef.current;
      if (cur === 0) widthsRef.current[0] = r.scrollWidth;
      if (cur === 1) widthsRef.current[1] = r.scrollWidth;
      const w0 = widthsRef.current[0];
      const w1 = widthsRef.current[1] || (w0 ? Math.max(0, w0 - CIRCLES_SAVED_ESTIMATE) : 0);
      const next = w0 === 0 || w0 <= available ? 0 : w1 <= available ? 1 : 2;
      if (next !== stageRef.current) {
        stageRef.current = next;
        setStage(next);
      }
    };
    // On webOS the first ResizeObserver delivery can measure after browser layout.
    // Measuring here forces a synchronous layout of the whole detail page.
    let initialMeasure = isTvBuild();
    if (!initialMeasure) measure();
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    const widths = new WeakMap<Element, number>();
    const ro = new ResizeObserver((entries) => {
      if (initialMeasure) {
        initialMeasure = false;
        for (const { target, contentRect } of entries) widths.set(target, contentRect.width);
        measure();
        return;
      }
      for (const { target, contentRect } of entries) {
        if (widths.get(target) === contentRect.width) continue;
        widths.set(target, contentRect.width);
        schedule();
      }
    });
    ro.observe(row);
    if (section) ro.observe(section);
    const mo = new MutationObserver(schedule);
    mo.observe(row, { childList: true, characterData: true, subtree: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, deps);

  return stage;
}

export function HeroActionOverflow({
  meta,
  isFav,
  onToggleFavorite,
  hasTrailer,
  onTrailer,
  canDownload,
  showWatched = false,
  onWatched,
  watchedMark = false,
  showSync = false,
  listItem = null,
  simkl = null,
  anilist = null,
  mal = null,
  pmdb = null,
}: {
  meta: Meta;
  isFav: boolean;
  onToggleFavorite: () => void;
  hasTrailer: boolean;
  onTrailer: () => void;
  canDownload: boolean;
  showWatched?: boolean;
  onWatched?: () => void;
  watchedMark?: boolean;
  showSync?: boolean;
  listItem?: ListItemInput | null;
  simkl?: { harborId: string; type: "movie" | "series" } | null;
  anilist?: { harborId: string } | null;
  mal?: { harborId: string } | null;
  pmdb?: { harborId: string; type: "movie" | "series" } | null;
}) {
  const t = useT();
  const { openPicker } = useView();
  useDownloads();
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [menu, setMenu] = useState(false);
  const [listMenu, setListMenu] = useState(false);

  const dl = canDownload ? activeDownloadFor(meta.id, null, null) : null;
  const downloading = dl?.status === "downloading";
  const done = dl?.status === "done";
  const failed = dl?.status === "error";
  const pct = Math.round((dl?.ratio ?? 0) * 100);

  return (
    <>
      <HoverTooltip label={t("More actions")} align="center" disabled={menu} className="shrink-0">
        <button
          ref={btnRef}
          type="button"
          aria-label={t("More actions")}
          onClick={() => setMenu((open) => !open)}
          className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-canvas/80 text-ink transition-[transform,background-color] duration-200 hover:bg-canvas/95 active:scale-[0.94]"
        >
          <MoreHorizontal size={20} strokeWidth={1.9} />
          {isFav && (
            <span className="absolute end-2.5 top-2.5 h-1.5 w-1.5 rounded-full bg-accent" />
          )}
        </button>
      </HoverTooltip>
      <AnchoredMenu anchorRef={btnRef} open={menu} onClose={() => setMenu(false)} width={224}>
        <div
          role="menu"
          data-tv-focus-scope
          className="flex max-h-[min(70vh,480px)] flex-col overflow-y-auto rounded-xl border border-edge bg-elevated p-1 shadow-[0_18px_50px_-15px_rgba(0,0,0,0.7)] animate-popover-in [&>*]:shrink-0"
        >
          {showSync && (
            <>
              {simkl && (
                <SimklMenuItems
                  key={`simkl:${simkl.harborId}`}
                  harborId={simkl.harborId}
                  title={meta.name}
                  type={simkl.type}
                  onAction={() => setMenu(false)}
                />
              )}
              {anilist && (
                <AnilistMenuItems
                  key={`anilist:${anilist.harborId}`}
                  harborId={anilist.harborId}
                  title={meta.name}
                  onAction={() => setMenu(false)}
                />
              )}
              {mal && (
                <MalMenuItems
                  key={`mal:${mal.harborId}`}
                  harborId={mal.harborId}
                  title={meta.name}
                  onAction={() => setMenu(false)}
                />
              )}
              {pmdb && (
                <PmdbMenuItems
                  key={`pmdb:${pmdb.harborId}`}
                  harborId={pmdb.harborId}
                  type={pmdb.type}
                  onAction={() => setMenu(false)}
                />
              )}
              <TraktMenuItems
                harborId={meta.id}
                type={meta.type === "series" ? "series" : "movie"}
                onAction={() => setMenu(false)}
              />
              <div className="my-1 h-px bg-edge-soft" />
            </>
          )}
          <Item
            icon={
              isFav ? (
                <UiIcon name="unfavorite" className="h-3.5 w-3.5" />
              ) : (
                <UiIcon name="favorite" className="h-3.5 w-3.5" />
              )
            }
            label={isFav ? t("Favorited") : t("Favorite")}
            active={isFav}
            onClick={() => {
              onToggleFavorite();
              setMenu(false);
            }}
          />
          {listItem && (
            <Item
              icon={<UiIcon name="list" className="h-3.5 w-3.5" />}
              label={t("Add to list")}
              onClick={() => {
                setMenu(false);
                setListMenu(true);
              }}
            />
          )}
          {showWatched && (
            <Item
              icon={
                watchedMark ? (
                  <UiIcon name="mark-unwatched" className="h-3.5 w-3.5" />
                ) : (
                  <UiIcon name="mark-watched" className="h-3.5 w-3.5" />
                )
              }
              label={watchedMark ? t("Marked watched") : t("Mark watched")}
              active={watchedMark}
              onClick={() => {
                onWatched?.();
                setMenu(false);
              }}
            />
          )}
          {hasTrailer && (
            <Item
              icon={<UiIcon name="trailer" className="h-3.5 w-3.5" />}
              label={t("Watch trailer")}
              onClick={() => {
                onTrailer();
                setMenu(false);
              }}
            />
          )}
          {canDownload && (
            <Item
              icon={
                downloading ? (
                  <X size={14} strokeWidth={2.2} />
                ) : done ? (
                  <Check size={14} strokeWidth={2.4} />
                ) : failed ? (
                  <RotateCw size={14} strokeWidth={2.2} />
                ) : (
                  <ArrowDownToLine size={14} strokeWidth={2} />
                )
              }
              label={
                downloading
                  ? t("Downloading {pct}%  ·  cancel", { pct })
                  : done
                    ? t("Saved offline")
                    : failed
                      ? t("Retry download")
                      : t("Download for offline")
              }
              active={done}
              onClick={() => {
                if (downloading && dl) cancelDownload(dl.id);
                else openPicker(meta, undefined, { intent: "download" });
                setMenu(false);
              }}
            />
          )}
          <TvMenuKeys onClose={() => setMenu(false)} />
        </div>
      </AnchoredMenu>
      {listItem && (
        <AddToListMenu
          item={listItem}
          anchorRef={btnRef}
          open={listMenu}
          onClose={() => setListMenu(false)}
        />
      )}
    </>
  );
}

function Item({
  icon,
  label,
  onClick,
  active,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className={`flex h-9 items-center gap-2.5 rounded-lg px-3 text-start text-[13px] transition-colors ${
        danger
          ? "text-danger hover:bg-danger/10"
          : active
            ? "text-accent hover:bg-raised"
            : "text-ink hover:bg-raised"
      }`}
    >
      <span className={danger ? "text-danger" : active ? "text-accent" : "text-ink-muted"}>
        {icon}
      </span>
      {label}
    </button>
  );
}
