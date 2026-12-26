import { useSyncExternalStore } from "react";
import { Bell, ChevronRight, LogIn, MessageSquare } from "lucide-react";
import { AvatarImage } from "@/components/avatar-image";
import { DmUnreadBadge } from "@/components/dm/dm-unread-badge";
import { useT } from "@/lib/i18n";
import { useActiveKid } from "@/lib/profiles";
import { requestOpenDm, useDmUnreadBadgeCount } from "@/lib/social/dm-store";
import { openNotificationCenter } from "@/lib/social/notification-open";
import { openMyProfile } from "@/lib/social/open-my-profile";
import { PRESENCE_META, PRESENCE_ORDER, setStatus, useMyPresence } from "@/lib/social/presence";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";

export function MobileSettingsAccount({ onOpenAccount }: { onOpenAccount: () => void }) {
  const t = useT();
  const author = useSyncExternalStore(subscribeAuthor, currentAuthor);
  const activeKid = useActiveKid();
  if (activeKid) return null;

  return (
    <button
      type="button"
      className="mb-4 flex w-full min-w-0 items-center gap-3 rounded-2xl border border-edge-soft bg-surface p-3 text-start active:bg-elevated"
      onClick={() => {
        if (!author) onOpenAccount();
        else
          void openMyProfile(author.handle)
            .then((opened) => {
              if (!opened) onOpenAccount();
            })
            .catch(() => {});
      }}
    >
      <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-elevated text-accent">
        {author ? (
          <AvatarImage src={author.avatar} className="size-full object-cover" />
        ) : (
          <LogIn size={22} aria-hidden />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[16px] font-semibold text-ink">
          {author
            ? author.username || author.handle || t("Harbor account")
            : t("Sign in to Harbor")}
        </span>
        <span className="truncate text-[13px] text-ink-muted">
          {author
            ? author.handle
              ? `@${author.handle}`
              : t("View my profile")
            : t("Sign in or create an account")}
        </span>
      </span>
      <ChevronRight size={18} className="dir-icon shrink-0 text-ink-subtle" aria-hidden />
    </button>
  );
}

export function MobileSettingsSocial() {
  const t = useT();
  const author = useSyncExternalStore(subscribeAuthor, currentAuthor);
  const activeKid = useActiveKid();
  const status = useMyPresence();
  const dmUnread = useDmUnreadBadgeCount();
  if (!author || activeKid) return null;

  return (
    <div className="hset-rail-band">
      <h2 className="hset-rail-band-title" id="mobile-settings-social-heading">
        Harbor Social
      </h2>
      <div
        className="hset-category-pages"
        role="group"
        aria-labelledby="mobile-settings-social-heading"
      >
        <button type="button" className="hset-rail-row" onClick={() => requestOpenDm()}>
          <MessageSquare size={19} className="shrink-0" aria-hidden />
          <span className="hset-rail-label">{t("Messages")}</span>
          {dmUnread > 0 && <DmUnreadBadge count={dmUnread} />}
          <ChevronRight size={16} className="mobile-settings-chevron dir-icon" aria-hidden />
        </button>
        <button type="button" className="hset-rail-row" onClick={openNotificationCenter}>
          <Bell size={19} className="shrink-0" aria-hidden />
          <span className="hset-rail-label">{t("Notification center")}</span>
          <ChevronRight size={16} className="mobile-settings-chevron dir-icon" aria-hidden />
        </button>
        <label className="hset-rail-row">
          <span
            className={`mx-1 size-2.5 shrink-0 rounded-full ${PRESENCE_META[status].dot}`}
            aria-hidden
          />
          <span className="hset-rail-label">{t("Set status")}</span>
          <select
            value={status}
            onChange={(event) => {
              const next = PRESENCE_ORDER.find((value) => value === event.currentTarget.value);
              if (next) setStatus(next);
            }}
            className="ms-auto min-w-0 max-w-[54%] truncate rounded-lg bg-elevated px-2 py-2 text-[13px] text-ink"
          >
            {PRESENCE_ORDER.map((value) => (
              <option key={value} value={value}>
                {t(PRESENCE_META[value].label)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
