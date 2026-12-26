import { useEffect, useRef } from "react";
import { useT } from "@/lib/i18n";
import { ProxiedImg } from "../manga-read/proxied-img";

export function PageThumbnails({
  urls,
  selected,
  current,
  disabled,
  onPick,
}: {
  urls: string[];
  selected: number;
  current: number;
  disabled: boolean;
  onPick: (page: number) => void;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  // Bound image decoding and network work for exceptionally long webtoon chapters.
  const start = Math.max(0, Math.min(selected - 8, urls.length - 17));
  const end = Math.min(urls.length, start + 17);
  useEffect(() => {
    const active = root.current?.querySelector<HTMLElement>('[data-thumbnail-selected="true"]');
    if (!active || !root.current) return;
    root.current.scrollLeft =
      active.offsetLeft -
      root.current.offsetLeft -
      (root.current.clientWidth - active.clientWidth) / 2;
  }, [selected, start]);
  if (!urls.length) return null;
  return (
    <section aria-label={t("Page thumbnails")} className="flex flex-col gap-2">
      <span className="text-xs font-semibold text-ink-subtle">{t("Page thumbnails")}</span>
      <div
        ref={root}
        dir="ltr"
        className="relative flex touch-pan-x snap-x gap-2 overflow-x-auto overscroll-x-contain px-1 py-1"
      >
        {urls.slice(start, end).map((url, i) => {
          const index = start + i;
          return (
            <button
              key={index}
              type="button"
              disabled={disabled}
              aria-label={t("Page {n}", { n: index + 1 })}
              aria-current={index === current ? "page" : undefined}
              data-thumbnail-selected={index === selected}
              onClick={() => onPick(index + 1)}
              className={`flex w-[66px] shrink-0 snap-center flex-col items-center gap-1 rounded-lg p-1 text-xs tabular-nums disabled:opacity-50 ${index === selected ? "bg-accent/20 ring-2 ring-accent text-ink" : "bg-raised/70 text-ink-muted"}`}
            >
              <div className="flex h-24 w-full items-center justify-center overflow-hidden rounded bg-black/30">
                <ProxiedImg url={url} className="max-h-full max-w-full object-contain" />
              </div>
              <span>
                {index + 1}
                {index === current ? " •" : ""}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
