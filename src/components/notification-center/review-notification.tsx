import { useEffect, useState } from "react";
import { Film, Heart, MessageSquare, Send } from "lucide-react";
import { CoverImg } from "@/components/cover-img";
import { useT } from "@/lib/i18n";
import type { CenterNotif } from "@/lib/social/notifications";
import { socialGet } from "@/lib/social/client";
import { createReviewComment, loadReviewCommentPage } from "@/lib/social/review-comment-api";
import { useView } from "@/lib/view";
import { profileMediaMeta } from "@/lib/social/profile-media-meta";
import { COMMENT_MAX, validateComment } from "@/views/profile/text-safety";

type Review = {
  id: string;
  contentId: string;
  contentType: string;
  title?: string;
  posterUrl?: string;
  review?: string;
  score?: number;
  spoiler?: boolean;
};

const string = (value: unknown) => (typeof value === "string" ? value : "");
const COMMENT_PREVIEW_LIMIT = 240;

export function reviewNotificationActor(notif: CenterNotif) {
  const actor = notif.data?.actor as
    | { name?: unknown; handle?: unknown; avatarUrl?: unknown }
    | undefined;
  const handle = string(actor?.handle);
  return { handle, name: string(actor?.name) || handle, avatarUrl: string(actor?.avatarUrl) };
}

export function ReviewNotificationIdentity({
  notif,
  variant,
}: {
  notif: CenterNotif;
  variant: "poster" | "actor";
}) {
  const large = variant === "actor";
  const actor = large ? reviewNotificationActor(notif) : null;
  const src = large ? actor?.avatarUrl : string(notif.data?.posterUrl) || notif.cover;
  const comment = notif.kind === "review_comment";
  const Icon = comment ? MessageSquare : Heart;
  const tone = comment ? "bg-accent text-canvas" : "bg-danger text-canvas";
  return (
    <span className={`relative inline-flex shrink-0 ${large ? "size-14" : "h-12 w-8"}`}>
      <span
        className={`grid size-full place-items-center overflow-hidden bg-elevated font-semibold text-ink-muted ring-1 ring-edge ${large ? "rounded-full" : "rounded-md"}`}
      >
        {src ? (
          <CoverImg src={src} alt="" className="size-full object-cover" draggable={false} />
        ) : actor ? (
          Array.from(actor.name)[0]?.toLocaleUpperCase() || "?"
        ) : (
          <Film size={15} aria-hidden />
        )}
      </span>
      <span
        className={`absolute -bottom-1 -end-1 grid place-items-center rounded-full ring-2 ring-canvas ${tone} ${large ? "size-8" : "size-[18px]"}`}
        aria-hidden
      >
        <Icon size={large ? 17 : 10} strokeWidth={2.4} fill={comment ? "none" : "currentColor"} />
      </span>
    </span>
  );
}

export function ReviewNotificationDetail(props: {
  notif: CenterNotif;
  onOpenProfile: (handle: string) => void;
  onNavigate?: () => void;
}) {
  return <ReviewNotificationContent key={props.notif.id} {...props} />;
}

function ReviewNotificationContent({
  notif,
  onOpenProfile,
  onNavigate,
}: Parameters<typeof ReviewNotificationDetail>[0]) {
  const t = useT();
  const { openMeta, openManga } = useView();
  const [review, setReview] = useState<Review | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [sent, setSent] = useState(false);
  const [fullComment, setFullComment] = useState<string | null>(null);
  const data = notif.data ?? {};
  const actor = reviewNotificationActor(notif);
  const comment = notif.kind === "review_comment";
  const commentId = string(data.commentId);
  const preview = string(data.commentPreview);
  const suppliedComment = typeof data.commentBody === "string" ? data.commentBody : undefined;
  const commentBody = suppliedComment ?? fullComment ?? preview;
  const reviewId = string(data.reviewId) || (!comment ? notif.targetId : undefined);

  useEffect(() => {
    const controller = new AbortController();
    setReview(null);
    if (!reviewId || data.available === false) {
      setUnavailable(true);
      return;
    }
    setUnavailable(false);
    void socialGet<Review>(`/social/reviews/${encodeURIComponent(reviewId)}`, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setReview(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setUnavailable(true);
      });
    return () => controller.abort();
  }, [reviewId, data.available]);

  useEffect(() => {
    setFullComment(null);
    if (!comment || !reviewId || !commentId || data.available === false) return;
    if (suppliedComment !== undefined || (preview && preview.length < COMMENT_PREVIEW_LIMIT))
      return;

    const controller = new AbortController();
    const restoreComment = async () => {
      const seen = new Set<string | undefined>();
      let cursor: string | undefined;
      do {
        seen.add(cursor);
        const page = await loadReviewCommentPage(reviewId, cursor, controller.signal);
        if (controller.signal.aborted) return;
        const match = page.comments.find((row) => row.id === commentId);
        if (match) {
          setFullComment(match.body);
          return;
        }
        cursor = page.nextCursor;
      } while (cursor && !seen.has(cursor));
      setFullComment("");
    };
    void restoreComment().catch(() => {
      // The server's preview remains available if history can't be reached.
    });
    return () => controller.abort();
  }, [comment, commentId, data.available, preview, reviewId, suppliedComment]);

  const title = review?.title || string(data.titleName) || t("Review");
  const poster = review?.posterUrl || string(data.posterUrl) || notif.cover;

  const openTitle = () => {
    if (!review) return;
    if (review.contentType === "manga") openManga(review.contentId);
    else openMeta(profileMediaMeta(review.contentId, review.contentType, { name: title, poster }));
    onNavigate?.();
  };
  const submit = async () => {
    if (!review || !commentId || !draft.trim() || sending) return;
    const issue = validateComment(draft, 0, Date.now(), COMMENT_MAX);
    if (issue) {
      setSendError(issue);
      return;
    }
    setSending(true);
    setSendError("");
    try {
      await createReviewComment(review.id, draft.trim(), commentId);
      setDraft("");
      setReplyOpen(false);
      setSent(true);
    } catch {
      setSendError("Could not post your comment.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-5 pt-4">
      <div className="rounded-xl border border-edge-soft bg-surface p-3">
        <div className="flex items-center gap-3">
          {poster && (
            <CoverImg src={poster} alt="" className="h-14 w-10 shrink-0 rounded-md object-cover" />
          )}
          <div className="min-w-0 flex-1">
            <button
              type="button"
              disabled={!review}
              className="text-start text-sm font-semibold text-ink [overflow-wrap:anywhere] enabled:hover:underline"
              onClick={openTitle}
              dir="auto"
            >
              {title}
            </button>
            {typeof review?.score === "number" && (
              <p className="mt-1 text-xs text-ink-muted">
                {t("Your rating {n}/10", { n: review.score })}
              </p>
            )}
          </div>
        </div>
        {review?.review?.trim() && (
          <div className="mt-3 space-y-1.5 border-t border-edge-soft pt-3">
            <p className="text-xs font-semibold text-ink-muted">{t("Your review")}</p>
            {review.spoiler && !revealed ? (
              <button
                type="button"
                className="text-sm font-medium text-accent"
                onClick={() => setRevealed(true)}
              >
                {t("Show spoiler")}
              </button>
            ) : (
              <p
                dir="auto"
                className="whitespace-pre-wrap text-sm leading-relaxed text-ink [overflow-wrap:anywhere]"
              >
                {review.review}
              </p>
            )}
          </div>
        )}
      </div>
      <div className="space-y-3 rounded-xl border border-edge-soft bg-elevated/50 p-4">
        <div className="flex items-center gap-4">
          <ReviewNotificationIdentity notif={notif} variant="actor" />
          <div className="min-w-0 space-y-1">
            {actor.handle ? (
              <button
                type="button"
                className="block max-w-full text-start text-sm font-semibold text-ink hover:underline [overflow-wrap:anywhere]"
                dir="auto"
                onClick={() => onOpenProfile(actor.handle)}
              >
                {actor.name}
              </button>
            ) : (
              <p className="text-sm font-semibold">{actor.name || t("Someone")}</p>
            )}
            <p className="text-xs text-ink-muted">
              {t(comment ? "Commented on your review" : "Liked your review")}
            </p>
          </div>
        </div>
        {comment && commentBody && data.available !== false && !unavailable && (
          <div className="space-y-3 border-t border-edge-soft pt-3">
            <blockquote
              dir="auto"
              className="whitespace-pre-wrap text-sm leading-relaxed text-ink [overflow-wrap:anywhere]"
            >
              {commentBody}
            </blockquote>
            {review && commentId && !replyOpen && !sent && (
              <button
                type="button"
                className="rounded-lg bg-elevated px-3 py-2 text-xs font-semibold hover:bg-raised"
                onClick={() => setReplyOpen(true)}
              >
                {t("Reply")}
              </button>
            )}
            {replyOpen && (
              <form
                className="space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit();
                }}
              >
                <textarea
                  rows={3}
                  maxLength={COMMENT_MAX}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={t("Reply")}
                  aria-label={t("Reply")}
                  dir="auto"
                  className="w-full resize-y rounded-lg border border-edge bg-canvas p-2 text-sm focus-visible:outline-2 focus-visible:outline-accent"
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    className="px-2 text-xs text-ink-muted"
                    onClick={() => {
                      setReplyOpen(false);
                      setSendError("");
                    }}
                  >
                    {t("Cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-canvas disabled:opacity-50"
                  >
                    <Send size={13} aria-hidden />
                    {t("Reply")}
                  </button>
                </div>
                {sendError && (
                  <p role="alert" className="text-xs text-danger">
                    {t(sendError)}
                  </p>
                )}
              </form>
            )}
            {sent && (
              <p role="status" className="text-xs text-success">
                {t("Sent")}
              </p>
            )}
          </div>
        )}
      </div>
      {unavailable && (
        <p role="status" className="text-sm text-ink-subtle">
          {t("This review is no longer available.")}
        </p>
      )}
    </div>
  );
}
