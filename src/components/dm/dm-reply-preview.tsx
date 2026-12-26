import { useEffect, useState } from "react";
import { Film, Reply } from "lucide-react";
import { ImdbIcon } from "@/components/icons/imdb-icon";
import { readActiveStremioAuthKey } from "@/lib/auth";
import type { Meta } from "@/lib/cinemeta";
import { useT } from "@/lib/i18n";
import type { DmMessage } from "@/lib/social/dm";
import { loadSharedTitleMetadata } from "@/lib/social/shared-title-metadata";

export function DmReplyPreview({
  reply,
  onJump,
}: {
  reply: NonNullable<DmMessage["reply"]>;
  onJump?: () => void;
}) {
  const t = useT();
  const share = !reply.deleted && reply.share?.type === "title" ? reply.share : undefined;
  const { id, title, poster, mediaType } = share ?? {};
  const [resolved, setResolved] = useState<{ id: string; meta: Meta }>();
  useEffect(() => {
    if (!id) return;
    let active = true;
    void loadSharedTitleMetadata({ id, title, poster, mediaType }, readActiveStremioAuthKey())
      .then((result) => {
        if (active && result) setResolved({ id, meta: result.meta });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id, title, poster, mediaType]);

  const meta = resolved && resolved.id === id ? resolved.meta : undefined;
  const cover = meta?.poster || poster;
  const imdb = meta && (meta.id.startsWith("tt") || meta.imdb_id) ? meta.imdbRating : undefined;
  const content = (
    <>
      {share && (
        <span className="grid h-11 w-8 shrink-0 place-items-center overflow-hidden rounded-md bg-current/10">
          {cover ? (
            <img src={cover} alt="" loading="lazy" className="size-full object-cover" />
          ) : (
            <Film size={15} aria-hidden />
          )}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="mb-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide opacity-80">
          <Reply size={13} className="shrink-0 rtl:scale-x-[-1]" aria-hidden />
          <span className="truncate">
            {t("Reply")}
            {reply.senderName ? (
              <>
                <span aria-hidden> · </span>
                <bdi>{reply.senderName}</bdi>
              </>
            ) : null}
          </span>
        </span>
        <span className="line-clamp-2 whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
          {reply.deleted
            ? t("Message deleted")
            : share
              ? title || meta?.name || t("Title")
              : reply.body}
        </span>
      </span>
      {imdb && (
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-current/10 px-1.5 py-1 font-semibold tabular-nums"
          dir="ltr"
          aria-label={"IMDb " + imdb + "/10"}
        >
          <ImdbIcon className="h-3 w-auto" />
          {imdb}
        </span>
      )}
    </>
  );
  const style =
    "flex w-full min-w-0 items-center gap-2 rounded-lg border-s-[3px] border-current/50 bg-current/10 p-2 text-start text-xs";
  return onJump ? (
    <button
      type="button"
      className={
        style + " hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-current"
      }
      onClick={onJump}
    >
      {content}
    </button>
  ) : (
    <div className={style}>{content}</div>
  );
}
