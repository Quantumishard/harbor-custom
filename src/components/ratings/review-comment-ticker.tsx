import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/views/profile/profile-bits";
import { useT } from "@/lib/i18n";
import { captureSessionScope } from "@/lib/theme-auth";
import { useReviewEngagement } from "@/lib/social/review-engagement";
import { type ReviewCommentPage } from "@/lib/social/review-comment-api";
import { parseQuotedBody } from "@/lib/ratings/quote";
import { segmentProfanity } from "@/views/profile/text-safety";
import { loadCommentPreviewPage } from "@/lib/social/review-comment-preview";
import "./review-comment-ticker.css";

export function ReviewCommentTicker({
  reviewId,
  onOpen,
}: {
  reviewId: string;
  onOpen: () => void;
}) {
  const { value } = useReviewEngagement(reviewId);
  return (
    <CommentTicker
      key={reviewId + ":" + value.threadVersion}
      reviewId={reviewId}
      version={value.threadVersion ?? 0}
      onOpen={onOpen}
    />
  );
}

function CommentTicker({
  reviewId,
  version,
  onOpen,
}: {
  reviewId: string;
  version: number;
  onOpen: () => void;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [foreground, setForeground] = useState(!document.hidden);
  const [page, setPage] = useState<ReviewCommentPage>();
  const [cursor, setCursor] = useState<string>();
  const [index, setIndex] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [failed, setFailed] = useState(false);
  const row = page?.comments[index];
  const singleComment = page?.comments.length === 1 && !page.nextCursor && !cursor;
  useEffect(() => {
    const observer =
      typeof IntersectionObserver === "undefined"
        ? undefined
        : new IntersectionObserver((entries) =>
            setVisible(entries.some((entry) => entry.isIntersecting)),
          );
    if (observer && root.current) observer.observe(root.current);
    else setVisible(true);
    const visibility = () => setForeground(!document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (!visible || !foreground) return;
    let live = true;
    const isCurrent = captureSessionScope();
    setFailed(false);
    void loadCommentPreviewPage(reviewId, version, cursor)
      .then((next) => {
        if (live && isCurrent()) {
          setPage(next);
          setIndex(0);
          setCycle((n) => n + 1);
        }
      })
      .catch(() => {
        if (live && isCurrent()) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [reviewId, version, cursor, visible, foreground]);
  const advance = () => {
    if (!page || singleComment) return;
    if (index + 1 < page.comments.length) setIndex(index + 1);
    else if (page.nextCursor && page.nextCursor !== cursor) {
      setPage(undefined);
      setCursor(page.nextCursor);
    } else if (cursor) {
      setPage(undefined);
      setCursor(undefined);
    } else setIndex(0);
    setCycle((n) => n + 1);
  };
  const text =
    row &&
    segmentProfanity(parseQuotedBody(row.body).text.replace(/\s+/g, " "))
      .map((part) => (part.masked ? "••••" : part.text))
      .join("");
  return (
    <div
      ref={root}
      className="review-comment-ticker flex min-w-0 flex-1 items-center gap-1"
      data-paused={!visible || !foreground}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("Comments")}
        className="min-w-0 flex-1 overflow-hidden rounded-md text-start text-xs text-ink-muted focus-visible:outline-2 focus-visible:outline-accent"
      >
        {row ? (
          <span
            key={row.id + ":" + cycle}
            className="review-comment-ticker-line"
            data-static={singleComment}
            onAnimationEnd={() => {
              if (visible && foreground) advance();
            }}
          >
            <Avatar
              src={row.author?.avatarUrl}
              size={20}
              alias={row.author?.displayName || row.author?.handle}
            />
            <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
              <bdi className="font-medium text-ink">
                {row.author?.displayName || row.author?.handle}
              </bdi>
              {" · "}
              <bdi>{text || t("Comment")}</bdi>
            </span>
          </span>
        ) : (
          <span>{t(failed ? "Open review discussion" : "Loading comments…")}</span>
        )}
      </button>
    </div>
  );
}
