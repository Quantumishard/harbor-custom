import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Heart, Loader2, MessageSquare } from "lucide-react";
import { useT } from "@/lib/i18n";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import type { PublicRating, RatingsSummary } from "@/lib/ratings/types";
import type { QuickReview } from "@/lib/social/quick-reviews";
import { loadProfileReviewSummary } from "@/lib/social/profile-review-summary";
import { useReviewActions } from "./use-review-actions";
import { ReviewCommentTicker } from "./review-comment-ticker";
import { ReviewDiscussion } from "./review-comments";

type ProfileReviewProps = {
  handle: string;
  rating: PublicRating | RatingsSummary["recent"][number];
  initiallyOpen?: boolean;
  showCommentPreview?: boolean;
};
export function ProfileReviewActions(props: ProfileReviewProps) {
  const author = useSyncExternalStore(subscribeAuthor, currentAuthor, currentAuthor);
  const rating = props.rating as PublicRating;
  const owner = JSON.stringify([
    author?.id,
    props.handle,
    rating.mediaType,
    rating.itemKey,
    rating.reviewId ?? rating.id,
  ]);
  return <ProfileReviewActionsBody {...props} key={owner} owner={owner} />;
}
function ProfileReviewActionsBody({
  handle,
  rating,
  initiallyOpen = false,
  showCommentPreview = !rating.spoiler,
  owner,
}: ProfileReviewProps & { owner: string }) {
  const t = useT();
  const [loaded, setLoaded] = useState<{ owner: string; review: QuickReview }>();
  const summary = loaded?.owner === owner ? loaded.review : undefined;
  const root = useRef<HTMLDivElement>(null);
  const expanded = useRef(false);
  const publicRating = rating as PublicRating;
  const actions = useReviewActions({
    handle,
    target: rating,
    reviewId: summary?.id ?? publicRating.reviewId ?? publicRating.id,
    initialLike: summary
      ? { count: summary.reactions.count, mine: summary.reactions.viewerReacted }
      : publicRating.reactions,
    initialCommentCount: summary?.comments.count ?? publicRating.comments?.count,
  });
  useEffect(() => {
    let live = true,
      requested = false;
    const load = () => {
      if (requested) return;
      requested = true;
      void loadProfileReviewSummary(handle, publicRating)
        .then((review) => {
          if (live) setLoaded({ owner, review });
        })
        .catch(() => {});
    };
    const element = root.current;
    const observer =
      typeof IntersectionObserver === "undefined"
        ? undefined
        : new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              load();
              observer?.disconnect();
            }
          });
    if (observer && element) observer.observe(element);
    else load();
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, [owner, handle, rating.itemKey, rating.mediaType, publicRating.id, publicRating.reviewId]);
  useEffect(() => {
    if (initiallyOpen && !expanded.current) {
      expanded.current = true;
      void actions.toggleComments().then(() => {
        requestAnimationFrame(() => root.current?.scrollIntoView?.({ block: "nearest" }));
      });
    }
  }, [initiallyOpen, actions.toggleComments]);
  const ready = !!summary || !!publicRating.reactions;
  return (
    <div ref={root} data-profile-review-actions className="mt-3">
      <div className="flex flex-wrap items-center gap-1 text-xs text-ink-muted">
        <button
          type="button"
          aria-label={t(actions.like.mine ? "Remove like" : "Like this review")}
          aria-pressed={actions.like.mine}
          disabled={actions.liking}
          onClick={() => void actions.toggleLike()}
          title={t("Likes")}
          className={
            "inline-flex min-h-8 items-center gap-1 rounded-lg px-1.5 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-accent " +
            (actions.like.mine ? "text-accent" : "")
          }
        >
          {actions.liking ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Heart size={14} className={actions.like.mine ? "fill-current" : ""} />
          )}
          {ready ? actions.like.count : "—"}
        </button>
        <button
          type="button"
          aria-label={t("Comments")}
          aria-expanded={actions.threadOpen}
          disabled={actions.openingThread}
          onClick={() => void actions.toggleComments()}
          title={t("Comments")}
          className="inline-flex min-h-8 items-center gap-1 rounded-lg px-1.5 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-accent"
        >
          <MessageSquare size={14} />
          {ready ? (actions.commentCount ?? 0) : "—"}
        </button>
        {showCommentPreview && actions.id && (actions.commentCount ?? 0) > 0 && (
          <ReviewCommentTicker reviewId={actions.id} onOpen={() => void actions.toggleComments()} />
        )}
      </div>
      {actions.likeError && (
        <p role="status" className="mt-1 text-xs text-ink-subtle">
          {t(
            actions.likeError === "auth"
              ? "Sign in to like reviews."
              : "Could not update this like.",
          )}
        </p>
      )}
      {actions.threadOpen && (
        <div className="mt-2 border-t border-edge-soft pt-2">
          <ReviewDiscussion reviewId={actions.id} onCount={actions.onCommentCount} />
        </div>
      )}
    </div>
  );
}
