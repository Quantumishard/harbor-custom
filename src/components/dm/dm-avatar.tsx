import { PRESENCE_META, verifiedProfilePresence } from "@/lib/social/presence";
import { useProfileCardSummary } from "@/lib/social/profile-card-summary";
import type { DmUser } from "@/lib/social/dm";
import { useRef, useState } from "react";

const SIZE = {
  sm: "h-8 w-8 text-[12px]",
  md: "h-10 w-10 text-[14px]",
  lg: "h-11 w-11 text-[15px]",
} as const;

export function DmAvatar({
  user,
  size = "md",
  showPresence = false,
  resolvedPresence,
}: {
  user:
    | (Pick<DmUser, "displayName" | "avatarUrl" | "presence"> & Partial<Pick<DmUser, "handle">>)
    | null;
  size?: keyof typeof SIZE;
  showPresence?: boolean;
  resolvedPresence?: DmUser["presence"];
}) {
  const [failedImage, setFailedImage] = useState<string>();
  const presenceRef = useRef<HTMLSpanElement>(null);
  const { summary, failed } = useProfileCardSummary(
    showPresence ? (user?.handle ?? "") : "",
    presenceRef,
  );
  const name = (user?.displayName || "?").trim();
  const label =
    (typeof Intl.Segmenter === "function"
      ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name)][0]?.segment
      : Array.from(name)[0]
    )?.toUpperCase() || "?";
  const presence = resolvedPresence ?? (failed ? undefined : verifiedProfilePresence(summary));
  return (
    <span
      ref={showPresence && user?.handle ? presenceRef : undefined}
      className={`relative inline-flex shrink-0 ${SIZE[size]}`}
    >
      {user?.avatarUrl && failedImage !== user.avatarUrl ? (
        <img
          src={user.avatarUrl}
          alt=""
          loading="lazy"
          onError={() => setFailedImage(user.avatarUrl)}
          className="h-full w-full rounded-full object-cover ring-1 ring-edge-soft"
          style={{ clipPath: "circle(50%)" }}
        />
      ) : (
        <span className="grid h-full w-full place-items-center rounded-full bg-elevated font-semibold text-ink-muted ring-1 ring-edge-soft">
          {label}
        </span>
      )}
      {showPresence && presence && (
        <span
          aria-hidden
          className={`absolute -bottom-0.5 -end-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-canvas ${PRESENCE_META[presence].dot}`}
        />
      )}
    </span>
  );
}
