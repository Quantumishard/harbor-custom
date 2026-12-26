import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Meta } from "@/lib/cinemeta";
import { loadSharedTitleMetadata, sharedSeriesCounts } from "@/lib/social/shared-title-metadata";
import {
  readSharedTitle,
  sharedTitleKind,
  type SharedTitle,
} from "@/lib/social/shared-title-reference";
export { sharedTitleKind } from "@/lib/social/shared-title-reference";
export type { SharedTitle } from "@/lib/social/shared-title-reference";
import { readActiveStremioAuthKey } from "@/lib/auth";
import { useSharedTitleText } from "@/lib/social/shared-title-localization";
import { useSettings } from "@/lib/settings";
import { smartPlayEpisode } from "@/lib/smart-play";
import { useView } from "@/lib/view";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import { loadTitleRatingSummary } from "@/lib/social/title-reviews";
import { profileMediaMeta } from "@/lib/social/profile-media-meta";
import { useT } from "@/lib/i18n";
import { Poster } from "./poster";
import { ImdbIcon } from "@/components/icons/imdb-icon";
import { HarborMark } from "@/components/icons/harbor-mark";
import { Avatar } from "@/views/profile/profile-bits";
import type { TitleRating } from "@/lib/social/review-rank";
import { CardHoverOverlay, cardHoverPosterClass } from "./pick-card/card-hover";
import { hoverPreviewEnter, hoverPreviewLeave } from "@/lib/hover-preview/store";

export function SharedTitleCard({ title: rawTitle }: { title: SharedTitle }) {
  const title = readSharedTitle(rawTitle);
  const t = useT();
  const { settings } = useSettings();
  const { openMeta, openManga, openPicker } = useView();
  const author = useSyncExternalStore(subscribeAuthor, currentAuthor, currentAuthor);
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [chapter, setChapter] = useState<string>();
  const [mangaId, setMangaId] = useState<string>();
  const [counts, setCounts] = useState<{ seasons?: number; episodes?: number }>();
  const [rating, setRating] = useState<{
    key: string;
    average: number | null;
    friends: TitleRating[];
  } | null>(null);
  const [error, setError] = useState(false);
  const kind = sharedTitleKind(title);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let stopped = false;
    setMeta(null);
    setChapter(undefined);
    setRating(null);
    setError(false);
    setMangaId(undefined);
    setCounts(undefined);
    void loadSharedTitleMetadata(title, readActiveStremioAuthKey())
      .then((result) => {
        if (stopped) return;
        setMeta(result?.meta ?? null);
        setChapter(result?.chapter);
        setMangaId(result?.mangaId);
        setCounts(result?.counts);
        setError(!result);
      })
      .catch(() => {
        if (!stopped) setError(true);
      });
    return () => {
      stopped = true;
    };
  }, [visible, title.id, title.title, title.poster, kind]);
  const localizedMeta = useSharedTitleText(meta, visible, settings);
  const effective =
    localizedMeta ?? profileMediaMeta(title.id, kind, { name: title.title, poster: title.poster });
  const ratingKind = kind ?? (meta?.type === "series" ? "series" : meta ? "movie" : undefined);
  const ratingKey = JSON.stringify([title.id, ratingKind, author?.id]);
  useEffect(() => {
    if (!visible || !ratingKind) return;
    let stopped = false;
    setRating(null);
    void loadTitleRatingSummary({
      itemKey: title.id,
      mediaType: ratingKind as "movie" | "series" | "anime" | "manga",
    })
      .then((result) => {
        const score = result.averageScore;
        if (!stopped)
          setRating({
            key: ratingKey,
            average: typeof score === "number" && Number.isFinite(score) ? score : null,
            friends: result.friends ?? [],
          });
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [visible, title.id, ratingKind, author?.id, ratingKey]);
  const open = () => {
    if (kind === "manga") {
      if (mangaId) openManga(mangaId);
      else setError(true);
    } else if (meta || kind) openMeta(effective);
    else setError(true);
  };
  const hoverStyle = settings.hoverPreviewEnabled ? settings.cardHoverStyle : "none";
  const { seasons, episodes } = { ...sharedSeriesCounts(meta), ...counts };
  const average = rating?.key === ratingKey ? rating.average : null;
  const friends = rating?.key === ratingKey ? rating.friends : [];
  const friendLabel =
    friends.length === 1
      ? t("1 friend rated this")
      : t("{count} friends rated this", { count: friends.length });
  return (
    <article
      ref={root}
      data-shared-title-card
      className="my-1 w-full min-w-0 overflow-hidden rounded-xl bg-surface text-ink ring-1 ring-edge-soft"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="flex items-start gap-3 p-3">
        <div
          className={
            "group relative w-20 shrink-0 overflow-hidden rounded-lg " +
            cardHoverPosterClass(hoverStyle)
          }
          onMouseEnter={(event) => {
            if (meta) hoverPreviewEnter(effective, event.currentTarget, event.buttons);
          }}
          onMouseLeave={(event) => hoverPreviewLeave(event.currentTarget)}
        >
          <button
            type="button"
            className="block w-full rounded-lg focus-visible:outline-2 focus-visible:outline-accent"
            onClick={open}
            aria-label={t("Open {title}", { title: effective.name || title.id })}
          >
            <Poster
              src={effective.poster || title.poster}
              seed={effective.name || title.id}
              ratio="portrait"
              className="rounded-lg"
            />
          </button>
          <CardHoverOverlay
            meta={effective}
            style={hoverStyle}
            onPlay={() =>
              effective.type === "manga"
                ? mangaId && openManga(mangaId)
                : openPicker(effective, smartPlayEpisode(effective), {
                    autoPlay: settings.instantPlay,
                  })
            }
          />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <button
            type="button"
            onClick={open}
            title={effective.name || title.title || title.id}
            dir="auto"
            className="block w-full text-start text-[15px] font-semibold leading-snug hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span className="line-clamp-3 [overflow-wrap:anywhere]">
              {effective.name || title.title || title.id}
            </span>
          </button>
          <div className="flex flex-wrap gap-x-2 gap-y-1 text-[11px] text-ink-subtle">
            {meta?.releaseInfo && <span dir="auto">{meta.releaseInfo}</span>}
            {effective.type === "movie" && meta?.runtime && <span dir="auto">{meta.runtime}</span>}
            {!!seasons && <span dir="auto">{t("{count} seasons", { count: seasons })}</span>}
            {!!episodes && <span dir="auto">{t("{count} episodes", { count: episodes })}</span>}
            {chapter && <span dir="auto">{t("Chapter {chapter}", { chapter })}</span>}
          </div>
          {effective.description && (
            <p
              dir="auto"
              tabIndex={0}
              role="region"
              aria-label={t("Synopsis")}
              className="max-h-36 overflow-y-auto overscroll-contain whitespace-pre-line pe-1 text-xs leading-relaxed text-ink-muted focus-visible:outline-2 focus-visible:outline-accent"
              onWheel={(event) => event.stopPropagation()}
            >
              {effective.description}
            </p>
          )}
          {error && (
            <p role="status" className="text-xs text-ink-subtle">
              {t("Title details are unavailable. Try again later.")}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-edge-soft px-3 py-2.5">
        {meta?.imdbRating && (meta.id.startsWith("tt") || meta.imdb_id) && (
          <span
            dir="ltr"
            title={"IMDb · " + meta.imdbRating + "/10"}
            aria-label={"IMDb " + meta.imdbRating + "/10"}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums"
          >
            <ImdbIcon className="h-4 w-8 shrink-0" />
            <span>{meta.imdbRating}</span>
          </span>
        )}
        <span
          dir="ltr"
          className="ms-auto inline-flex items-center gap-2 rounded-full bg-elevated/80 px-3 py-1.5 ring-1 ring-edge-soft shadow-sm"
        >
          <span
            dir="ltr"
            title={
              average === null
                ? t("No available ratings yet.")
                : t("Harbor users average score") + " · " + average.toFixed(1) + "/10"
            }
            aria-label={
              average === null
                ? t("No available ratings yet.")
                : t("Harbor users average score") + " " + average.toFixed(1) + "/10"
            }
            className={
              "inline-flex flex-col items-center gap-0.5 text-xs font-semibold leading-none tabular-nums" +
              (friends.length ? " border-e border-edge-soft pe-2" : "")
            }
          >
            <HarborMark className="size-3.5 shrink-0 text-[#eba018]" />
            <span>{average === null ? "—" : average.toFixed(1)}</span>
          </span>
          {friends.length > 0 && (
            <span
              role="img"
              aria-label={friendLabel}
              title={friendLabel}
              className="inline-flex items-center -space-x-1.5 rtl:space-x-reverse"
            >
              {friends.slice(0, 3).map((friend) => (
                <span
                  key={friend.handle}
                  title={(friend.alias || friend.handle) + " · " + friend.score + "/10"}
                  className="inline-flex size-5 shrink-0 overflow-hidden rounded-full bg-canvas ring-2 ring-surface"
                >
                  <Avatar src={friend.avatarUrl} alias={friend.alias || friend.handle} size={20} />
                </span>
              ))}
              {friends.length > 3 && (
                <span className="ps-3 text-[10px] text-ink-subtle">+{friends.length - 3}</span>
              )}
            </span>
          )}
        </span>
      </div>
    </article>
  );
}
