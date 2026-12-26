import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n";
import { fetchFriends, type Friend } from "@/lib/social/friends";
import { mentionToken } from "@/lib/social/mentions";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import { useStateOf } from "@/lib/use-state-of";
import { Avatar } from "./profile-bits";

const MAX_OPTIONS = 6;
const TTL = 60000;

let cache: { whose: string | null; at: number; friends: Promise<Friend[]> } | null = null;

const account = () => currentAuthor()?.id ?? null;

function loadFriends(whose: string | null): Promise<Friend[]> {
  if (cache?.whose === whose && Date.now() - cache.at < TTL) return cache.friends;
  const friends: Promise<Friend[]> = fetchFriends().catch(() => {
    if (cache?.friends === friends) cache = null;
    return [];
  });
  cache = { whose, at: Date.now(), friends };
  return friends;
}

function rank(friends: Friend[], query: string): Friend[] {
  const q = query.toLowerCase();
  if (!q) return friends.slice(0, MAX_OPTIONS);
  const hit = (f: Friend, fn: (v: string) => boolean) =>
    fn(f.handle.toLowerCase()) || fn(f.alias.toLowerCase());
  const starts = friends.filter((f) => hit(f, (v) => v.startsWith(q)));
  const rest = friends.filter((f) => !starts.includes(f) && hit(f, (v) => v.includes(q)));
  return [...starts, ...rest].slice(0, MAX_OPTIONS);
}

export type MentionSuggest = ReturnType<typeof useMentionSuggest>;

export function useMentionSuggest(text: string, caret: number) {
  const token = useMemo(() => mentionToken(text, caret), [text, caret]);
  const whose = useSyncExternalStore(subscribeAuthor, account);
  const [friends, setFriends] = useStateOf<Friend[]>(whose, []);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!token) {
      setDismissedAt(null);
      return;
    }
    let live = true;
    void loadFriends(whose).then((f) => live && setFriends(f));
    return () => {
      live = false;
    };
  }, [token, whose, setFriends]);

  const options = useMemo(() => (token ? rank(friends, token.query) : []), [friends, token]);
  const open = !!token && options.length > 0 && dismissedAt !== token.start;
  const active = Math.max(0, Math.min(index, options.length - 1));

  useEffect(() => {
    setIndex(0);
  }, [token?.query]);

  return {
    token,
    options,
    open,
    index: active,
    move: (step: number) =>
      setIndex((i) => (options.length ? (i + step + options.length) % options.length : 0)),
    hover: setIndex,
    dismiss: () => setDismissedAt(token?.start ?? null),
  };
}

export function MentionPicker({
  suggest,
  onPick,
}: {
  suggest: MentionSuggest;
  onPick: (friend: Friend) => void;
}) {
  const t = useT();
  if (!suggest.open) return null;
  return (
    <div
      role="listbox"
      aria-label={t("People you can mention")}
      className="absolute bottom-full start-0 z-30 mb-2 w-full overflow-hidden rounded-[12px] border border-edge-soft bg-elevated py-1 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.7)]"
    >
      {suggest.options.map((f, i) => (
        <button
          key={f.handle}
          type="button"
          role="option"
          aria-selected={i === suggest.index}
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => suggest.hover(i)}
          onClick={() => onPick(f)}
          className={`flex w-full items-center gap-2.5 px-2.5 py-1.5 text-start transition-colors ${
            i === suggest.index ? "bg-raised" : ""
          }`}
        >
          <Avatar src={f.avatarUrl} size={28} online={f.online} alias={f.alias} />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
            {f.alias}
          </span>
          <span className="shrink-0 text-[12px] text-ink-subtle">@{f.handle}</span>
        </button>
      ))}
    </div>
  );
}
