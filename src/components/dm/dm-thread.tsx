import { DmReplyPreview } from "./dm-reply-preview";
import { DmImage } from "./dm-image";
import { DmCopyMessage, DmMessageText } from "./dm-message-content";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  Archive,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  Loader2,
  Pencil,
  Send,
  Trash2,
  X,
  Reply,
  RotateCcw,
  Paperclip,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  deleteDmMessage,
  editDmMessage,
  listDmMessages,
  markDmRead,
  reactToDmMessage,
  setDmMuted,
  unreactToDmMessage,
  type DmError,
  type DmMessage,
  type DmShare,
} from "@/lib/social/dm";
import {
  dmConversationById,
  refreshDm,
  useDmState,
  sendDmMessage,
  hideDmConversation,
  retryDmMessage,
  discardDmMessage,
  acknowledgeDmMessages,
  rememberDmConversation,
} from "@/lib/social/dm-store";
import { useDmAppearance } from "@/lib/social/dm-appearance";
import { dmDraft, rememberDmDraft } from "@/lib/social/dm-drafts";
import { dmClock, dmDay } from "@/lib/social/dm-format";
import { PRESENCE_META, presenceStatusLabel, verifiedProfilePresence } from "@/lib/social/presence";
import { useProfileCardSummary } from "@/lib/social/profile-card-summary";
import { requestOpenProfile } from "@/lib/social/open-profile";
import { UserHoverCard } from "@/views/profile/user-hover-card";
import { DmAvatar } from "./dm-avatar";
import { DmReactionPicker } from "./dm-reaction-picker";
import { SharedTitleCard } from "@/components/shared-title-card";

const PAGE = 30;
const POLL_MS = 6_000;

function compareMessages(a: DmMessage, b: DmMessage): number {
  const at = Date.parse(b.at) - Date.parse(a.at);
  if (at !== 0) return at;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function mergeMessages(prev: DmMessage[], incoming: DmMessage[]): DmMessage[] {
  const byId = new Map(prev.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort(compareMessages);
}

function friendlyError(err: unknown): string {
  const e = err as DmError;
  const code = (e.body as { error?: string } | undefined)?.error;
  if (code === "image_too_large") return "Images must be 8 MB or smaller.";
  if (code === "invalid_image" || code === "no_image") return "That image could not be read.";
  if (code === "slow_down") return "You are sending messages too quickly. Wait a moment.";
  if (code === "daily_cap") return "You have reached today's message limit.";
  if (code === "too_long") return "That message is too long.";
  if (e.status === 401) return "Your session expired. Sign in again.";
  return e.message || "Something went wrong. Try again.";
}

const SHARE_ICON: Record<DmShare["type"], string> = {
  profile: "@",
  group: "#",
  title: "■",
  review: "★",
  list: "≡",
};

/** Renders a validated Harbor reference. It is a link, never remote HTML. */
function ShareCard({ share }: { share: DmShare }) {
  if (share.type === "title") return <SharedTitleCard title={share} />;
  const label =
    share.title ||
    (share.type === "profile"
      ? `@${share.id}`
      : share.type === "group"
        ? `#${share.id}`
        : share.id);
  return (
    <div className="mb-1 flex items-center gap-2 rounded-lg bg-current/10 p-1.5 text-start">
      {share.poster ? (
        <img
          src={share.poster}
          alt=""
          className="h-10 w-7 shrink-0 rounded object-cover"
          draggable={false}
        />
      ) : (
        <span className="grid h-10 w-7 shrink-0 place-items-center rounded bg-current/10 text-[11px] font-bold">
          {SHARE_ICON[share.type]}
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate text-[12px] font-semibold">{label}</span>
        <span className="block text-[10.5px] opacity-70">{share.type}</span>
      </span>
    </div>
  );
}

export function DmThread({
  conversationId,
  onBack,
  onClose,
  visible = true,
}: {
  conversationId: string;
  onBack: () => void;
  onClose: () => void;
  visible?: boolean;
}) {
  const t = useT();
  const dm = useDmState();
  const appearance = useDmAppearance();
  const conv = dmConversationById(conversationId);
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [olderLoading, setOlderLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The launcher mounts one chat per conversation (its key), so a draft is read once, here.
  const [draft, setDraft] = useState(() => dmDraft(conversationId).text);
  // The preview belongs to the kept draft, so closing the chat leaves it alone.
  const [imageDraft, setImageDraft] = useState(() => dmDraft(conversationId).image);
  const imageDraftRef = useRef(imageDraft);
  const fileRef = useRef<HTMLInputElement>(null);
  const [replying, setReplying] = useState(() => dmDraft(conversationId).replyTo);
  useEffect(
    () => rememberDmDraft(conversationId, { text: draft, replyTo: replying, image: imageDraft }),
    [conversationId, draft, replying, imageDraft],
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [muted, setMuted] = useState(!!conv?.muted);

  const listRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const atBottom = useRef(true);
  const readThrough = useRef<string | null>(null);
  const olderRequest = useRef(false);
  const scrollAnchor = useRef<{ height: number; top: number } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    setMuted(!!conv?.muted);
  }, [conv?.muted]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 80) void loadOlder();
  };

  // Initial page and background polling for the open thread.
  useEffect(() => {
    let stopped = false;
    readThrough.current = null;
    setMessages([]);
    setNextCursor(undefined);
    setError(null);
    setLoading(true);

    const ac = new AbortController();
    listDmMessages(conversationId, { limit: PAGE }, ac.signal)
      .then((page) => {
        if (stopped) return;
        setMessages(mergeMessages([], page.messages ?? []));
        if (page.conversation) rememberDmConversation(page.conversation);
        acknowledgeDmMessages(page.messages ?? []);
        setNextCursor(page.nextCursor);
      })
      .catch((err: unknown) => {
        if (stopped || (err as { name?: string }).name === "AbortError") return;
        setError(friendlyError(err));
      })
      .finally(() => {
        if (!stopped) setLoading(false);
      });

    let polling = false;
    const poll = () => {
      if (document.hidden) return;
      if (polling) return;
      polling = true;
      listDmMessages(conversationId, { limit: PAGE })
        .then((page) => {
          if (stopped) return;
          setMessages((prev) => mergeMessages(prev, page.messages ?? []));
          if (page.conversation) rememberDmConversation(page.conversation);
          acknowledgeDmMessages(page.messages ?? []);
        })
        .catch(() => {})
        .finally(() => {
          polling = false;
        });
    };
    const timer = window.setInterval(poll, POLL_MS);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);

    return () => {
      stopped = true;
      ac.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [conversationId]);

  // A conversation that is open is read, including messages that arrive while it is open.
  useEffect(() => {
    const latest = messages.find((message) => !message.mine);
    if (!visible || document.hidden) return;
    if (!latest) return;
    if (readThrough.current === latest.id) return;
    readThrough.current = latest.id;
    markDmRead(conversationId)
      .then(() => refreshDm({ silent: true }))
      .catch(() => {
        if (readThrough.current === latest.id) readThrough.current = null;
      });
  }, [conversationId, messages, visible]);

  useLayoutEffect(() => {
    const anchor = scrollAnchor.current;
    const el = listRef.current;
    if (anchor && el) {
      el.scrollTop = anchor.top + el.scrollHeight - anchor.height;
      scrollAnchor.current = null;
    }
  }, [messages]);

  useEffect(() => {
    if (loading) return;
    if (atBottom.current) scrollToBottom();
  }, [loading, messages, scrollToBottom]);

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [draft]);

  const ordered = useMemo(
    () =>
      mergeMessages(
        messages,
        dm.outbox.filter((message) => message.conversationId === conversationId),
      ).reverse(),
    [messages, dm.outbox, conversationId],
  );
  const messagesById = useMemo(
    () => new Map(ordered.map((message) => [message.id, message])),
    [ordered],
  );
  // An answer is kept while the chat is closed, and its message can be deleted meanwhile.
  useEffect(() => {
    if (replying && messagesById.get(replying.id)?.deleted) setReplying(null);
  }, [replying, messagesById]);
  const hasMessages = ordered.length > 0;
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) scrollToBottom();
    });
    if (listRef.current) observer.observe(listRef.current);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [hasMessages, scrollToBottom]);
  useLayoutEffect(() => {
    if (atBottom.current) scrollToBottom();
  }, [
    appearance.width,
    appearance.height,
    appearance.textSize,
    appearance.spacing,
    scrollToBottom,
  ]);

  const lastMine = useMemo(
    () =>
      [...ordered]
        .reverse()
        .find((m) => m.mine && !m.deleted && (!m.delivery || m.delivery === "sent")),
    [ordered],
  );
  const seen =
    dm.readReceipts &&
    !!lastMine &&
    !!conv?.otherReadAt &&
    Date.parse(conv.otherReadAt) >= Date.parse(lastMine.at);

  const loadOlder = async () => {
    if (!nextCursor || olderRequest.current || !alive.current) return;
    olderRequest.current = true;
    setOlderLoading(true);
    setActionError(null);
    try {
      const page = await listDmMessages(conversationId, { cursor: nextCursor, limit: PAGE });
      if (!alive.current) return;
      const el = listRef.current;
      if (el) scrollAnchor.current = { height: el.scrollHeight, top: el.scrollTop };
      setMessages((prev) => mergeMessages(prev, page.messages ?? []));
      setNextCursor(page.nextCursor);
    } catch (err) {
      if (!alive.current) return;
      setActionError(friendlyError(err));
    } finally {
      setOlderLoading(false);
      olderRequest.current = false;
    }
  };

  const openReply = async (id: string) => {
    const show = () => {
      const original = document.getElementById(`dm-message-${id}`);
      if (!original) return false;
      original.scrollIntoView({ block: "center", behavior: "auto" });
      return true;
    };
    if (show() || olderRequest.current) return;
    olderRequest.current = true;
    setOlderLoading(true);
    atBottom.current = false;
    let cursor = nextCursor;
    const visited = new Set<string>();
    try {
      while (cursor && alive.current && !visited.has(cursor)) {
        visited.add(cursor);
        const page = await listDmMessages(conversationId, { cursor, limit: PAGE });
        if (!alive.current) return;
        const el = listRef.current;
        if (el) scrollAnchor.current = { height: el.scrollHeight, top: el.scrollTop };
        setMessages((previous) => mergeMessages(previous, page.messages ?? []));
        setNextCursor(page.nextCursor);
        if (page.messages.some((message) => message.id === id)) {
          requestAnimationFrame(show);
          return;
        }
        cursor = page.nextCursor;
      }
      if (alive.current) setActionError(t("The original message is no longer available."));
    } catch (error) {
      if (alive.current) setActionError(friendlyError(error));
    } finally {
      olderRequest.current = false;
      if (alive.current) setOlderLoading(false);
    }
  };

  const send = async () => {
    const text = draft.trim();
    const image = imageDraft;
    if (!text && !image) return;
    const reply = replying;
    setDraft("");
    imageDraftRef.current = null;
    setImageDraft(null);
    setReplying(null);
    setActionError(null);
    try {
      atBottom.current = true;
      const pending = sendDmMessage(
        conversationId,
        text,
        undefined,
        reply ?? undefined,
        image ?? undefined,
      );
      requestAnimationFrame(() => scrollToBottom());
      const message = await pending;
      if (!alive.current) return;
      setMessages((prev) => mergeMessages(prev, [message]));
      atBottom.current = true;
      requestAnimationFrame(() => scrollToBottom(true));
    } catch (err) {
      if (!alive.current) return;
      setActionError(friendlyError(err));
    }
  };

  const retry = (message: DmMessage, allowDuplicate: boolean) => {
    setActionError(null);
    void retryDmMessage(message.clientId!, { allowDuplicate })
      .then((saved) => {
        if (alive.current) setMessages((prev) => mergeMessages(prev, [saved]));
      })
      .catch((error: unknown) => {
        if (alive.current) setActionError(friendlyError(error));
      });
  };

  const chooseImage = (file: File | undefined) => {
    if (!file || !dm.capabilities.images) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      setActionError(t("Choose a PNG, JPEG, WebP or GIF image."));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setActionError(t("Images must be 8 MB or smaller."));
      return;
    }
    if (imageDraftRef.current) URL.revokeObjectURL(imageDraftRef.current.preview);
    const next = { file, preview: URL.createObjectURL(file) };
    imageDraftRef.current = next;
    setImageDraft(next);
    setActionError(null);
  };
  const clearImage = () => {
    if (imageDraftRef.current) URL.revokeObjectURL(imageDraftRef.current.preview);
    imageDraftRef.current = null;
    setImageDraft(null);
  };
  const onComposerKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    void send();
  };

  const startEdit = (message: DmMessage) => {
    setEditingId(message.id);
    setEditDraft(message.body);
    setActionError(null);
  };

  const saveEdit = async (message: DmMessage) => {
    const text = editDraft.trim();
    if (!text || busyId) return;
    setBusyId(message.id);
    setActionError(null);
    try {
      const updated = await editDmMessage(message.id, text);
      setMessages((prev) => mergeMessages(prev, [updated]));
      setEditingId(null);
      setEditDraft("");
      void refreshDm({ silent: true });
    } catch (err) {
      setActionError(friendlyError(err));
    } finally {
      setBusyId(null);
    }
  };

  // Reactions are optimistic-free on purpose: the server returns the authoritative
  // list, so two devices cannot end up counting differently.
  const toggleReaction = async (message: DmMessage, emoji: string) => {
    const mine = message.reactions.some((r) => r.emoji === emoji && r.mine);
    try {
      const next = mine
        ? await unreactToDmMessage(message.id, emoji)
        : await reactToDmMessage(message.id, emoji);
      setMessages((prev) => mergeMessages(prev, [next]));
    } catch (err) {
      setActionError(friendlyError(err));
    }
  };
  const remove = async (message: DmMessage) => {
    if (busyId) return;
    setBusyId(message.id);
    setActionError(null);
    try {
      await deleteDmMessage(message.id);
      setMessages((prev) =>
        mergeMessages(prev, [{ ...message, body: "", deleted: true, edited: undefined }]),
      );
      void refreshDm({ silent: true });
    } catch (err) {
      setActionError(friendlyError(err));
    } finally {
      setBusyId(null);
    }
  };

  const toggleMute = async () => {
    const next = !muted;
    setMuted(next);
    setActionError(null);
    try {
      await setDmMuted(conversationId, next);
      void refreshDm({ silent: true });
    } catch (err) {
      setMuted(!next);
      setActionError(friendlyError(err));
    }
  };

  const hide = async () => {
    setActionError(null);
    try {
      await hideDmConversation(conversationId);
      onBack();
    } catch (err) {
      setActionError(friendlyError(err));
    }
  };

  const other = conv?.other ?? null;
  const name = other?.displayName ?? t("Conversation");
  const presenceRef = useRef<HTMLDivElement>(null);
  const { summary: presenceSummary, failed: presenceFailed } = useProfileCardSummary(
    other?.handle ?? "",
    presenceRef,
  );
  const presence = presenceFailed ? undefined : verifiedProfilePresence(presenceSummary);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={other?.handle ? presenceRef : undefined}
        className="flex shrink-0 items-center gap-1.5 border-b border-edge-soft px-2 py-2"
      >
        <button
          type="button"
          onClick={onBack}
          aria-label={t("Back to conversations")}
          title={t("Back to conversations")}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-elevated hover:text-ink"
        >
          <ArrowLeft size={17} aria-hidden />
        </button>
        <DmAvatar user={other} size="sm" showPresence />
        <div className="min-w-0 flex-1">
          {other?.handle ? (
            <UserHoverCard handle={other.handle} presence={presence}>
              <button
                type="button"
                onClick={() => {
                  requestOpenProfile(other.handle);
                  onClose();
                }}
                aria-label={t("Open profile")}
                title={name}
                dir="auto"
                className="block max-w-full truncate text-start text-[13.5px] font-semibold text-ink hover:underline"
              >
                {name}
              </button>
            </UserHoverCard>
          ) : (
            <p className="truncate text-[13.5px] font-semibold text-ink">{name}</p>
          )}
          <p className="flex items-center gap-1 truncate text-[11px] text-ink-subtle">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${presence ? PRESENCE_META[presence].dot : "bg-ink-subtle"}`}
              aria-hidden
            />
            {presence ? t(presenceStatusLabel(presence)) : t("Status unavailable")}
            {other?.handle ? (
              <span dir="ltr" className="truncate">
                @{other.handle}
              </span>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void toggleMute()}
          aria-label={muted ? t("Unmute conversation") : t("Mute conversation")}
          title={muted ? t("Unmute conversation") : t("Mute conversation")}
          aria-pressed={muted}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors hover:bg-elevated ${
            muted ? "text-accent" : "text-ink-muted hover:text-ink"
          }`}
        >
          {muted ? <BellOff size={15} aria-hidden /> : <Bell size={15} aria-hidden />}
        </button>
        <button
          type="button"
          onClick={() => void hide()}
          aria-label={t("Hide conversation from inbox")}
          title={t("Hide conversation from inbox")}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-elevated hover:text-danger"
        >
          <Archive size={15} aria-hidden />
        </button>
      </div>

      {actionError && (
        <p
          className="mx-3 mt-2 rounded-md bg-danger/10 px-3 py-1.5 text-[11.5px] text-danger"
          role="alert"
        >
          {actionError}
        </p>
      )}

      <div
        ref={listRef}
        onScroll={onScroll}
        onWheel={(event) => {
          if (event.deltaY < 0 && (listRef.current?.scrollTop ?? 0) < 80) void loadOlder();
        }}
        className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-3"
        aria-live="polite"
      >
        {loading ? (
          <div className="grid h-full place-items-center text-ink-subtle">
            <Loader2 size={20} className="animate-spin" aria-hidden />
          </div>
        ) : error ? (
          <div className="grid h-full place-items-center text-center">
            <div>
              <p className="text-[12.5px] text-ink-muted">{error}</p>
              <button
                type="button"
                onClick={onBack}
                title={t("Back to conversations")}
                className="mt-3 rounded-full bg-elevated px-3 py-1.5 text-[12px] font-semibold text-ink ring-1 ring-edge-soft"
              >
                {t("Back to conversations")}
              </button>
            </div>
          </div>
        ) : ordered.length === 0 ? (
          <div className="grid h-full place-items-center text-center">
            <div className="max-w-[220px]">
              <p className="text-[13px] font-semibold text-ink">{t("No messages yet")}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-ink-subtle">
                {t("Say hello. Messages here are private between the two of you.")}
              </p>
            </div>
          </div>
        ) : (
          <div ref={contentRef}>
            {olderLoading && (
              <div className="mb-3 flex justify-center">
                <span role="status" className="flex items-center gap-2 text-xs text-ink-subtle">
                  <Loader2 size={12} className="animate-spin" aria-hidden />
                  {t("Loading messages…")}
                </span>
              </div>
            )}
            {ordered.map((message, index) => {
              const prev = ordered[index - 1];
              const showDay = dmDay(prev?.at) !== dmDay(message.at);
              const mine = message.mine;
              const editing = editingId === message.id;
              const parent = message.reply && messagesById.get(message.reply.id);
              const reply = message.reply && {
                ...message.reply,
                deleted: message.reply.deleted || parent?.deleted,
                share: parent ? parent.share : message.reply.share,
              };
              return (
                <div key={message.clientId ?? message.id} id={`dm-message-${message.id}`}>
                  {showDay && (
                    <div className="my-3 flex items-center gap-2">
                      <span className="h-px flex-1 bg-edge-soft" aria-hidden />
                      <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-subtle">
                        {dmDay(message.at)}
                      </span>
                      <span className="h-px flex-1 bg-edge-soft" aria-hidden />
                    </div>
                  )}
                  <div
                    style={{ marginBottom: appearance.spacing }}
                    className={`group flex items-start gap-2 ${mine ? "justify-end" : "justify-start"}`}
                  >
                    {!mine && (
                      <DmAvatar
                        user={{
                          displayName: message.sender?.displayName ?? name,
                          avatarUrl: message.sender?.avatarUrl,
                          presence,
                        }}
                        size="sm"
                      />
                    )}
                    <div
                      className={`flex min-w-0 max-w-[80%] flex-col ${mine ? "items-end" : "items-start"}`}
                    >
                      <div
                        style={{ fontSize: appearance.textSize }}
                        className={`min-w-0 rounded-2xl px-3 py-2 leading-relaxed ${
                          mine
                            ? "rounded-be-2xl bg-accent text-canvas"
                            : "rounded-bs-2xl bg-elevated text-ink ring-1 ring-edge-soft"
                        }`}
                      >
                        {editing ? (
                          <div className="w-full min-w-0">
                            <textarea
                              autoFocus
                              value={editDraft}
                              maxLength={2000}
                              rows={2}
                              onChange={(e) => setEditDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (
                                  e.key === "Enter" &&
                                  !e.shiftKey &&
                                  !e.nativeEvent.isComposing
                                ) {
                                  e.preventDefault();
                                  void saveEdit(message);
                                }
                                if (e.key === "Escape") {
                                  e.stopPropagation();
                                  setEditingId(null);
                                }
                              }}
                              className="w-full resize-none rounded-md bg-canvas/20 px-2 py-1 text-[12.5px] text-inherit outline-none ring-1 ring-current/20 placeholder:text-current/60"
                            />
                            <div className="mt-1.5 flex justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="grid h-6 w-6 place-items-center rounded-full hover:bg-current/10"
                                aria-label={t("Cancel edit")}
                                title={t("Cancel edit")}
                              >
                                <X size={13} aria-hidden />
                              </button>
                              <button
                                type="button"
                                onClick={() => void saveEdit(message)}
                                disabled={!editDraft.trim() || busyId === message.id}
                                className="grid h-6 w-6 place-items-center rounded-full hover:bg-current/10 disabled:opacity-50"
                                aria-label={t("Save edit")}
                                title={t("Save edit")}
                              >
                                {busyId === message.id ? (
                                  <Loader2 size={13} className="animate-spin" aria-hidden />
                                ) : (
                                  <Check size={13} aria-hidden />
                                )}
                              </button>
                            </div>
                          </div>
                        ) : message.deleted ? (
                          <span className="italic opacity-70">{t("Message deleted")}</span>
                        ) : (
                          <>
                            {reply && (
                              <div className="mb-2">
                                <DmReplyPreview
                                  reply={reply}
                                  onJump={() => void openReply(reply.id)}
                                />
                              </div>
                            )}
                            {message.share && <ShareCard share={message.share} />}
                            {message.image && <DmImage image={message.image} visible={visible} />}
                            {message.body && <DmMessageText text={message.body} />}
                          </>
                        )}
                      </div>
                      {message.reactions.length > 0 && (
                        <div
                          className={`mt-1 flex flex-wrap items-center gap-1 ${mine ? "justify-end" : ""}`}
                        >
                          {message.reactions.map((r) => (
                            <button
                              key={r.emoji}
                              type="button"
                              onClick={() => void toggleReaction(message, r.emoji)}
                              aria-pressed={r.mine}
                              aria-label={t("React with {emoji}", { emoji: r.emoji })}
                              title={
                                r.mine
                                  ? t("Remove {emoji} reaction", { emoji: r.emoji })
                                  : t("React with {emoji}", { emoji: r.emoji })
                              }
                              className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[12px] tabular-nums transition-colors ${
                                r.mine
                                  ? "bg-elevated text-ink ring-1 ring-accent/50"
                                  : "bg-elevated text-ink hover:bg-raised ring-1 ring-edge-soft"
                              }`}
                            >
                              <span aria-hidden>{r.emoji}</span>
                              {r.count > 1 ? r.count : ""}
                            </button>
                          ))}
                        </div>
                      )}
                      <div
                        className={`mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-ink-subtle ${mine ? "flex-row-reverse" : ""}`}
                      >
                        <span className="tabular-nums">{dmClock(message.at)}</span>
                        {message.delivery && (
                          <span>
                            {t(
                              message.delivery === "uncertain"
                                ? "Check delivery"
                                : message.delivery === "failed"
                                  ? "Failed"
                                  : message.delivery === "sent"
                                    ? "Sent"
                                    : "Sending…",
                            )}
                          </span>
                        )}
                        {(message.delivery === "failed" || message.delivery === "uncertain") && (
                          <>
                            {message.delivery === "uncertain" && !dm.capabilities.idempotentSend ? (
                              <button
                                type="button"
                                title={t(
                                  "This message may already have been delivered. Sending it again can post it twice.",
                                )}
                                className="flex items-center gap-0.5 rounded-md px-1 hover:bg-elevated hover:text-ink"
                                onClick={() => retry(message, true)}
                              >
                                <RotateCcw size={11} aria-hidden />
                                {t("Send anyway")}
                              </button>
                            ) : (
                              <button
                                type="button"
                                title={t("Retry message")}
                                aria-label={t("Retry message")}
                                onClick={() => retry(message, false)}
                              >
                                <RotateCcw size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              title={t("Discard message")}
                              aria-label={t("Discard message")}
                              className="grid h-5 w-5 place-items-center rounded-full hover:bg-elevated hover:text-danger"
                              onClick={() => discardDmMessage(message.clientId!)}
                            >
                              <X size={11} aria-hidden />
                            </button>
                          </>
                        )}
                        {message.edited && !message.deleted && <span>{t("edited")}</span>}
                        {!message.deleted && !editing && message.body && (
                          <DmCopyMessage text={message.body} />
                        )}
                        {!message.deleted &&
                          !editing &&
                          (!message.delivery || message.delivery === "sent") && (
                            <span className="flex flex-wrap items-center gap-1">
                              {
                                <button
                                  type="button"
                                  disabled={!dm.capabilities.replies}
                                  title={t("Reply to message")}
                                  aria-label={t("Reply to message")}
                                  className="flex min-h-7 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-muted hover:bg-elevated disabled:opacity-40"
                                  onClick={() => {
                                    setReplying(message);
                                    textRef.current?.focus();
                                  }}
                                >
                                  <Reply size={13} />
                                  {t("Reply")}
                                </button>
                              }
                              {mine && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEdit(message)}
                                    className="grid h-5 w-5 place-items-center rounded-full hover:bg-elevated hover:text-ink"
                                    aria-label={t("Edit message")}
                                    title={t("Edit message")}
                                  >
                                    <Pencil size={11} aria-hidden />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void remove(message)}
                                    disabled={busyId === message.id}
                                    className="grid h-5 w-5 place-items-center rounded-full hover:bg-elevated hover:text-danger disabled:opacity-50"
                                    aria-label={t("Delete message")}
                                    title={t("Delete message")}
                                  >
                                    {busyId === message.id ? (
                                      <Loader2 size={11} className="animate-spin" aria-hidden />
                                    ) : (
                                      <Trash2 size={11} aria-hidden />
                                    )}
                                  </button>
                                </>
                              )}
                              <DmReactionPicker
                                onPick={(emoji) => void toggleReaction(message, emoji)}
                              />
                            </span>
                          )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            {seen && (
              <p className="mb-1 text-end text-[10px] text-ink-subtle">
                {t("Seen")} {dmClock(conv?.otherReadAt)}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-edge-soft p-2">
        {replying && (
          <div className="mb-2 flex items-center gap-2">
            <DmReplyPreview
              reply={{
                id: replying.id,
                senderName: replying.sender?.displayName,
                body: replying.body || replying.share?.title || (replying.image ? t("Image") : ""),
                share: replying.share,
                deleted: replying.deleted,
              }}
            />
            <button
              type="button"
              title={t("Cancel reply")}
              aria-label={t("Cancel reply")}
              onClick={() => setReplying(null)}
            >
              <X size={15} />
            </button>
          </div>
        )}
        {imageDraft && (
          <div className="mb-2 flex items-center gap-3 rounded-xl bg-elevated p-2">
            <img
              src={imageDraft.preview}
              alt={t("Image preview")}
              className="size-16 shrink-0 rounded-lg object-cover"
            />
            <span
              title={imageDraft.file.name}
              className="min-w-0 flex-1 truncate text-xs text-ink-muted"
            >
              {imageDraft.file.name}
            </span>
            <button
              type="button"
              onClick={clearImage}
              aria-label={t("Remove image")}
              className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-surface"
            >
              <X size={15} />
            </button>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          aria-label={t("Choose image")}
          onChange={(event) => {
            chooseImage(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <div className="flex items-end gap-1.5">
          <button
            type="button"
            disabled={!dm.capabilities.images}
            aria-label={t("Attach image")}
            title={t("Attach image")}
            onClick={() => fileRef.current?.click()}
            className="grid size-9 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-elevated disabled:opacity-40"
          >
            <Paperclip size={17} />
          </button>
          <textarea
            ref={textRef}
            value={draft}
            dir="auto"
            style={{ fontSize: appearance.textSize, unicodeBidi: "plaintext" }}
            rows={1}
            maxLength={2000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onComposerKey}
            onPaste={(event) => {
              const file = Array.from(event.clipboardData.files).find((file) =>
                file.type.startsWith("image/"),
              );
              if (file && dm.capabilities.images) {
                event.preventDefault();
                chooseImage(file);
              }
            }}
            placeholder={t("Message {name}", { name })}
            aria-label={t("Message {name}", { name })}
            className="max-h-32 min-h-9 min-w-0 flex-1 resize-none rounded-2xl bg-elevated px-3 py-2 text-[13px] text-ink outline-none ring-1 ring-edge-soft placeholder:text-ink-subtle focus:ring-edge"
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={!draft.trim() && !imageDraft}
            aria-label={t("Send message")}
            title={t("Send message")}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-canvas transition-opacity disabled:opacity-40"
          >
            <Send size={15} aria-hidden />
          </button>
        </div>
        {draft.length > 1800 && (
          <p className="mt-1 text-end text-[10px] tabular-nums text-ink-subtle">
            {draft.length}/2000
          </p>
        )}
      </div>
    </div>
  );
}
