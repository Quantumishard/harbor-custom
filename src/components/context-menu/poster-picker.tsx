import { Check, Download, X } from "lucide-react";
import { useEffect, useLayoutEffect, useId, useMemo, useState, useRef } from "react";
import { saveImageToDisk } from "@/lib/download/save-binary";
import type { Meta } from "@/lib/cinemeta";
import { t } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { clearTitlePoster, setTitlePoster, useTitlePoster } from "@/lib/title-poster";
import { imageLangRanker } from "@/lib/providers/tmdb/tmdb-image-lang";
import { IMG } from "@/lib/providers/tmdb/tmdb-client";
import { fetchMovieAssets } from "@/lib/providers/tmdb/tmdb-images";
import { ModalShell, useModalExit } from "../modal-shell";

async function posterUrls(meta: Meta, key: string, signal: AbortSignal) {
  if (!key) return [];

  const { posterSource } = await import("./poster-source");
  const source = await posterSource(meta, key, signal);
  if (signal.aborted) return [];
  if (!source) {
    if (navigator.onLine === false) throw new Error("Offline");
    return [];
  }
  const images = await fetchMovieAssets(key, source.id, source.language);
  signal.throwIfAborted();
  if (!images) throw new Error("Poster request failed");
  const rank = imageLangRanker(source.language);
  return (images.posters ?? [])
    .filter((p) => p.file_path)
    .sort(
      (a, b) =>
        rank(b.iso_639_1) - rank(a.iso_639_1) || (b.vote_average ?? 0) - (a.vote_average ?? 0),
    )
    .map((p) => IMG + "/w342" + p.file_path);
}

const FIRST = 9;
const PRELOAD = 24;
const CONCURRENT = 4;
const WINDOW_MS = 5000;

// TMDB identifies an artwork by its path, regardless of the requested rendition.
function rendition(url: string, size: "w342" | "original") {
  if (!url.startsWith(IMG + "/")) return url;
  return url.replace(/\/t\/p\/(?:w\d+|original)\//, "/t/p/" + size + "/");
}

function Preview({
  url,
  priority,
  onLoad,
  onError,
}: {
  url: string;
  priority: boolean;
  onLoad: () => void;
  onError: () => void;
}) {
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const image = ref.current!;
    image.src = url;
    // Detaching an img alone can leave its download running in Chromium.
    return () => {
      image.removeAttribute("src");
    };
  }, [url]);
  return (
    <img
      ref={ref}
      alt=""
      fetchPriority={priority ? "high" : "auto"}
      className="h-full w-full object-cover"
      onLoad={onLoad}
      onError={onError}
    />
  );
}

function usePreviews(all: string[], ready: boolean, closing: boolean) {
  const grid = useRef<HTMLDivElement>(null);
  const [requested, request] = useState(() => new Set<string>());
  const [loaded, setLoaded] = useState(() => new Set<string>());
  const [failed, setFailed] = useState(() => new Set<string>());
  const [retry, setRetry] = useState(() => new Set<string>());
  const deadline = useRef(0);
  useEffect(() => {
    const root = grid.current;
    if (!root || closing || !ready) return;
    if (!deadline.current) deadline.current = performance.now() + WINDOW_MS;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .map((e) => (e.target as HTMLElement).dataset.poster!);
        if (visible.length) request((prev) => new Set([...prev, ...visible]));
      },
      { root },
    );
    root.querySelectorAll("[data-poster]").forEach((tile) => observer.observe(tile));
    return () => observer.disconnect();
  }, [ready, closing, all]);
  useEffect(() => {
    if (!ready || closing || performance.now() >= deadline.current) return;
    const pending = all
      .slice(FIRST, PRELOAD)
      .filter((url) => requested.has(url) && !loaded.has(url) && !failed.has(url));
    const next = all
      .slice(FIRST, PRELOAD)
      .filter((url) => !requested.has(url))
      .slice(0, Math.max(0, CONCURRENT - pending.length));
    if (next.length) request((prev) => new Set([...prev, ...next]));
  }, [all, ready, closing, requested, loaded, failed, request, deadline]);
  function onError(url: string) {
    if (retry.has(url)) setFailed((prev) => new Set(prev).add(url));
    else setRetry((prev) => new Set(prev).add(url));
  }
  function onLoad(url: string) {
    setLoaded((prev) => new Set(prev).add(url));
  }
  return { grid, requested, loaded, failed, retry, onLoad, onError };
}

export function PosterPicker({
  meta,
  displayedPoster,
  onClose,
}: {
  meta: Meta;
  displayedPoster?: string;
  onClose: () => void;
}) {
  const { settings } = useSettings();
  const { closing, close } = useModalExit(onClose);
  const label = useId();
  const pinned = useTitlePoster(meta.id);
  const shown = displayedPoster && rendition(displayedPoster, "w342");

  const base = meta.poster && rendition(meta.poster, "w342");
  const fallback = shown || base;
  const current = pinned ? rendition(pinned, "w342") : fallback;
  const [initial] = useState(current);
  const [loadFailed, setLoadFailed] = useState(false);
  const [choice, setChoice] = useState<string>();
  const [urls, setUrls] = useState<string[]>();
  const all = useMemo(
    () =>
      [...new Set([initial, ...(urls ?? []), fallback, base])].filter(
        (url): url is string => !!url,
      ),
    [initial, fallback, base, urls],
  );
  const { grid, requested, loaded, failed, retry, onLoad, onError } = usePreviews(
    all,
    !!urls,
    closing,
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message || saving) return;
    const timer = setTimeout(() => setMessage(""), 2500);
    return () => clearTimeout(timer);
  }, [message, saving]);
  async function download(url: string, index: number) {
    setSaving(true);
    setMessage(t("Downloading..."));
    try {
      const result = await saveImageToDisk(
        rendition(url, "original"),
        (meta.name.trim() || "media") + "-poster-" + (index + 1),
      );
      setMessage(result.saved ? t("Saved to disk") : "");
    } catch {
      setMessage(t("Download failed"));
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    if (closing) return;
    const controller = new AbortController();
    setLoadFailed(false);
    void posterUrls(meta, settings.addonOnlyMetadata ? "" : settings.tmdbKey, controller.signal)
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
        return [];
      })
      .then((result) => {
        if (!controller.signal.aborted) setUrls(result);
      });
    return () => {
      controller.abort();
    };
  }, [meta, settings.tmdbKey, settings.addonOnlyMetadata, closing]);
  const options = all.filter((url) => !failed.has(url));
  const changed = choice && choice !== current && options.includes(choice);
  function restore() {
    if (!clearTitlePoster(meta.id)) {
      setMessage(t("Could not save changes."));
      return false;
    }
    setChoice(undefined);
    return true;
  }
  return (
    <ModalShell width={434} closing={closing} onDismiss={close} labelledBy={label}>
      <div className="flex shrink-0 items-center justify-end px-3 pt-2">
        <span role="status" className="me-auto text-xs text-ink-muted">
          {message}
        </span>
        <span className="sr-only" id={label}>
          {t("poster.change")} – {meta.name}
        </span>
        <button
          type="button"
          className="rounded-md p-2 text-ink-muted hover:bg-elevated hover:text-ink"
          aria-label={t("Close")}
          onClick={close}
        >
          <X size={16} />
        </button>
      </div>
      <div
        ref={grid}
        className="mx-3 grid max-h-[394px] min-h-0 grid-cols-3 gap-3 overflow-y-auto overscroll-contain p-2 [@media(min-height:840px)]:max-h-[595px]"
      >
        {options.map((url, i) => (
          <div key={url} data-poster={url} className="group relative aspect-[2/3]">
            <button
              disabled={!loaded.has(url)}
              type="button"
              aria-label={meta.name + " " + (i + 1)}
              aria-current={url === current}
              aria-pressed={url === (choice ?? current)}
              onClick={() => setChoice(url)}
              className={`relative block h-full w-full overflow-hidden rounded-md bg-elevated transition-transform motion-safe:hover:scale-[1.025] ${url === (choice ?? current) ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""}`}
            >
              {(loaded.has(url) || (!closing && (i < FIRST || requested.has(url)))) && (
                <Preview
                  key={String(retry.has(url))}
                  url={url}
                  priority={i < FIRST}
                  onLoad={() => onLoad(url)}
                  onError={() => onError(url)}
                />
              )}
              {url === current && (
                <Check
                  size={22}
                  className="absolute end-2 top-2 rounded-full bg-accent p-1 text-canvas"
                />
              )}
            </button>
            {loaded.has(url) && (
              <button
                type="button"
                aria-label={t("Download")}
                title={t("Download")}
                disabled={saving}
                onClick={() => void download(url, i)}
                className="absolute bottom-2 end-2 flex h-8 w-8 items-center justify-center rounded-full bg-canvas/80 text-ink opacity-0 shadow-md backdrop-blur-md transition-opacity group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 disabled:cursor-wait"
              >
                <Download size={15} strokeWidth={2.2} />
              </button>
            )}
          </div>
        ))}
        {(loadFailed || !urls || options.length < 2) && (
          <p role="status" className="col-span-3 py-4 text-center text-sm text-ink-muted">
            {!urls && !loadFailed
              ? t("Loading…")
              : loadFailed || failed.size > 0
                ? t("Could not load image.")
                : t("poster.empty")}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap justify-center gap-3 p-4 text-[13px] font-semibold">
        <button
          type="button"
          className="rounded-md bg-accent px-4 py-2 text-canvas break-words max-w-full disabled:opacity-40"
          disabled={!changed || closing}
          onClick={() => {
            if (!choice || !changed) return;
            if (choice === fallback) {
              if (!restore()) return;
            } else if (!setTitlePoster(meta.id, choice)) {
              setMessage(t("Could not save changes."));
              return;
            }
            close();
          }}
        >
          {t("poster.confirm")}
        </button>
        <button
          type="button"
          className="rounded-md bg-elevated px-4 py-2 text-ink break-words max-w-full disabled:opacity-40"
          disabled={closing || (!pinned && !changed)}
          onClick={restore}
        >
          {t("poster.restore")}
        </button>
      </div>
    </ModalShell>
  );
}
