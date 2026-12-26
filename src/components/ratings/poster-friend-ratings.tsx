import { useEffect, useRef, useSyncExternalStore } from "react";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import { inferRatingMediaType } from "@/lib/ratings/types";
import { useTitleHoverSummary } from "@/lib/social/friend-review-index";
import { queuePosterRatingSummary } from "@/lib/social/poster-rating-summaries";
import { observeWithin } from "@/lib/visibility";
import { useT } from "@/lib/i18n";
import { Avatar } from "@/views/profile/profile-bits";
import { friendBadgePlan } from "./friend-review-badges";

export function PosterFriendRatings({
  metaId,
  kind,
  inline,
}: {
  metaId: string;
  kind: string;
  /** The faces end a line of other facts, in these sizes, instead of keeping a line of their own. */
  inline?: { face: number; height: number; marginTop?: number };
}) {
  const t = useT();
  const author = useSyncExternalStore(subscribeAuthor, currentAuthor, currentAuthor);
  const root = useRef<HTMLSpanElement>(null);
  const contentType = inferRatingMediaType(metaId, {
    type: kind,
    isAnime: /^(kitsu|mal|anilist|anidb):/i.test(metaId),
  });
  const summary = useTitleHoverSummary(contentType, metaId);
  useEffect(() => {
    const element = root.current;
    if (!element || !author) return;
    let cancel: (() => void) | undefined;
    let visible = false;
    let timer: number | undefined;
    const refresh = () => {
      cancel?.();
      cancel =
        visible && !document.hidden ? queuePosterRatingSummary(contentType, metaId) : undefined;
    };
    // Zero margin needs only the viewport. Its intersection already includes
    // clipping by the shelf and page, without a style walk for every badge.
    const stop = observeWithin(
      element,
      "0px",
      (entry) => {
        visible = entry.isIntersecting;
        window.clearInterval(timer);
        refresh();
        if (visible) timer = window.setInterval(refresh, 60_000);
      },
      null,
    );
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stop();
      cancel?.();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [author?.id, contentType, metaId]);
  if (!author) return null;
  const { shown, extra, total } = friendBadgePlan(summary?.friends ?? []);
  const label =
    total === 1 ? t("1 friend rated this") : t("{count} friends rated this", { count: total });
  // Without a rating the inline element leaves the line, so it takes no room and no gap. It stays
  // a real box, one pixel high and as wide as the card: the observer above reports nothing for an
  // element without a box.
  const place = !inline
    ? "flex h-5 min-w-0 items-center"
    : shown.length > 0
      ? "ms-auto flex shrink-0 items-center"
      : "pointer-events-none absolute inset-x-0 h-px";
  return (
    <span
      ref={root}
      data-poster-friend-ratings
      className={place}
      style={
        inline && shown.length > 0
          ? { height: inline.height, marginTop: inline.marginTop }
          : undefined
      }
    >
      {shown.length > 0 && (
        <span
          role="img"
          aria-label={label}
          title={label}
          className="inline-flex max-w-full items-center"
        >
          <span className="inline-flex items-center -space-x-1.5 rtl:space-x-reverse">
            {shown.map((friend) => (
              <Avatar
                key={friend.handle}
                src={friend.avatarUrl}
                alias={friend.alias}
                size={inline?.face ?? 18}
              />
            ))}
            {extra > 0 && (
              <span className="ps-2 text-[10px] tabular-nums text-ink-muted">+{extra}</span>
            )}
          </span>
        </span>
      )}
    </span>
  );
}
