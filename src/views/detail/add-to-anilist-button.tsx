import { confirmTrackerRemoval } from "@/lib/tracker-removal";
import { Check, ChevronDown, Lock, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import anilistLogo from "@/assets/anilist.png";
import { AnchoredMenu } from "@/components/anchored-menu";
import { HoverTooltip } from "@/components/hover-tooltip";
import { isAnilistNotFound } from "@/lib/anilist/errors";
import { anilistLoadRetry } from "@/lib/anilist/load-retry";
import {
  deleteListEntry,
  fetchListEntry,
  saveListEntry,
  setListEntryCustomList,
  type ListEntryInfo,
} from "@/lib/anilist/mutations";
import { useAnilist } from "@/lib/anilist/provider";
import { resolveAnilistMediaIdStrict } from "@/lib/anilist/sync";
import type { MediaListStatus } from "@/lib/anilist/types";
import { useT } from "@/lib/i18n";
import { notifyTrackerStatusChanged, useTrackerStatusVersion } from "@/lib/tracker-status-events";

const STATUS_LABELS: Record<MediaListStatus, string> = {
  CURRENT: "Watching",
  PLANNING: "Plan to Watch",
  COMPLETED: "Completed",
  REPEATING: "Rewatching",
  PAUSED: "On Hold",
  DROPPED: "Dropped",
};

const STATUS_ORDER: MediaListStatus[] = [
  "CURRENT",
  "PLANNING",
  "COMPLETED",
  "REPEATING",
  "PAUSED",
  "DROPPED",
];

export function AddToAnilistButton({ harborId, title }: { harborId: string; title: string }) {
  const t = useT();
  const { isConnected } = useAnilist();
  const trackerStatusVersion = useTrackerStatusVersion();
  const [mediaId, setMediaId] = useState<number | null>(null);
  const [entryId, setEntryId] = useState<number | null>(null);
  const [status, setStatus] = useState<MediaListStatus | null>(null);
  const [ready, setReady] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [entryLists, setEntryLists] = useState<string[]>([]);
  const [availableLists, setAvailableLists] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [unmapped, setUnmapped] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const autoRetries = useRef(0);

  useEffect(() => {
    autoRetries.current = 0;
    setAttempt(0);
    setMediaId(null);
    setReady(false);
    setLoadFailed(false);
    setUnmapped(false);
  }, [harborId]);

  useEffect(() => {
    if (!isConnected) {
      autoRetries.current = 0;
      return;
    }
    setReady(false);
    setLoadFailed(false);
    let cancelled = false;
    let timer: number | undefined;
    (async () => {
      let info: ListEntryInfo;
      try {
        const id = await resolveAnilistMediaIdStrict(harborId);
        if (cancelled) return;
        // No AniList id is known for this title, so there is nothing to retry.
        setUnmapped(id == null);
        if (id == null) return;
        setMediaId(id);
        // A failed request is not proof that the anime is absent from the list.
        // Keep the button hidden until the service confirms a real entry or null.
        info = await fetchListEntry(id);
      } catch (error) {
        if (cancelled) return;
        // The mapped id is gone from AniList, which no retry can change.
        if (isAnilistNotFound(error)) {
          setUnmapped(true);
          return;
        }
        const retry = anilistLoadRetry(error, autoRetries.current);
        // Waiting out a rate limit is still loading: a click could only be refused.
        const waitingOutLimit = retry?.rateLimited === true;
        setLoadFailed(!waitingOutLimit);
        if (retry) {
          timer = window.setTimeout(() => {
            autoRetries.current += 1;
            setAttempt((a) => a + 1);
          }, retry.delayMs);
        }
        return;
      }
      if (cancelled) return;
      autoRetries.current = 0;
      setEntryId(info.entry?.id ?? null);
      setStatus(info.entry?.status ?? null);
      setPrivacy(info.entry?.private ?? false);
      setEntryLists(info.entry?.customLists ?? []);
      setAvailableLists(info.customLists ?? []);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
    };
  }, [harborId, isConnected, attempt, trackerStatusVersion]);

  if (!isConnected || unmapped) return null;
  if (mediaId == null || !ready) {
    return (
      <button
        type="button"
        disabled={!loadFailed}
        onClick={() => {
          autoRetries.current = 0;
          setAttempt((value) => value + 1);
        }}
        className="flex h-12 shrink-0 items-center gap-2.5 rounded-full bg-canvas/80 px-5 text-[15px] text-ink-muted disabled:opacity-70"
      >
        <img src={anilistLogo} alt="" className="h-[18px] w-[18px] rounded-[3px]" />
        {loadFailed ? t("Retry AniList") : t("Loading AniList...")}
      </button>
    );
  }

  const setTo = async (next: MediaListStatus) => {
    if (busy) return;
    setActionError(null);
    setBusy(true);
    const prev = status;
    setStatus(next);
    try {
      const saved = await saveListEntry({ mediaId, status: next });
      setEntryId(saved.id);
      setStatus(saved.status);
      setMenuOpen(false);
      notifyTrackerStatusChanged();
    } catch {
      setStatus(prev);
      setActionError(t("AniList update failed. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (entryId == null || busy) return;
    if (!(await confirmTrackerRemoval(t, title, "AniList"))) return;
    setActionError(null);
    setBusy(true);
    const prevStatus = status;
    const prevEntry = entryId;
    const prevPrivacy = privacy;
    const prevLists = entryLists;
    setStatus(null);
    setEntryId(null);
    setPrivacy(false);
    setEntryLists([]);
    try {
      if (!(await deleteListEntry(prevEntry))) throw new Error("AniList did not confirm removal.");
      setMenuOpen(false);
      notifyTrackerStatusChanged();
    } catch {
      setActionError(t("AniList update failed. Try again."));
      setStatus(prevStatus);
      setEntryId(prevEntry);
      setPrivacy(prevPrivacy);
      setEntryLists(prevLists);
    } finally {
      setBusy(false);
    }
  };

  /** The flags are saved on their own so a status change never clears them. */
  const togglePrivate = async () => {
    const next = !privacy;
    setBusy(true);
    setPrivacy(next);
    try {
      await saveListEntry({ mediaId, private: next });
    } catch {
      setPrivacy(!next);
    } finally {
      setBusy(false);
    }
  };

  const toggleList = async (name: string) => {
    const isOn = !entryLists.includes(name);
    const tick = (on: boolean) =>
      setEntryLists((lists) => (on ? [...lists, name] : lists.filter((list) => list !== name)));
    setActionError(null);
    setBusy(true);
    tick(isOn);
    try {
      await setListEntryCustomList(mediaId, name, isOn);
    } catch {
      tick(!isOn);
      setActionError(t("AniList update failed. Try again."));
    } finally {
      setBusy(false);
    }
  };

  if (status == null) {
    return (
      <HoverTooltip
        label={actionError ?? t("Add {title} to AniList", { title })}
        align="center"
        className="shrink-0"
      >
        <button
          type="button"
          disabled={busy}
          onClick={() => void setTo("PLANNING")}
          className="flex h-12 items-center gap-2.5 rounded-full bg-canvas/80 px-6 text-[15px] font-medium text-ink transition-[transform,background-color] duration-200 hover:bg-canvas/95 active:scale-[0.98] disabled:opacity-60"
        >
          <img
            src={anilistLogo}
            alt=""
            className="h-[18px] w-[18px] rounded-[3px] object-contain"
          />
          <Plus size={16} strokeWidth={2.2} className="-ms-1" />
          {t("Add to AniList")}
        </button>
      </HoverTooltip>
    );
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={busy}
        onClick={() => setMenuOpen((v) => !v)}
        className="flex h-12 items-center gap-2.5 rounded-full border border-ink bg-ink/10 px-6 text-[15px] font-medium text-ink transition-[transform,background-color,border-color] duration-200 hover:bg-ink/20 active:scale-[0.98] disabled:opacity-60"
      >
        <img src={anilistLogo} alt="" className="h-[18px] w-[18px] rounded-[3px] object-contain" />
        {t(STATUS_LABELS[status])}
        <ChevronDown
          size={16}
          className={`text-ink-muted transition-transform ${menuOpen ? "rotate-180" : ""}`}
        />
      </button>
      <AnchoredMenu
        anchorRef={btnRef}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        width={224}
      >
        <div className="overflow-hidden rounded-2xl border border-edge bg-raised py-1.5 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.7)]">
          {STATUS_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void setTo(s)}
              className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-[13.5px] transition-colors ${
                s === status ? "text-ink" : "text-ink-muted hover:bg-elevated/60 hover:text-ink"
              }`}
            >
              {t(STATUS_LABELS[s])}
              {s === status && <Check size={15} className="text-ink" />}
            </button>
          ))}
          <div className="my-1 h-px bg-edge-soft" />
          <button
            type="button"
            onClick={() => void togglePrivate()}
            className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-[13.5px] transition-colors ${
              privacy ? "text-ink" : "text-ink-muted hover:bg-elevated/60 hover:text-ink"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Lock size={14} />
              {t("Private")}
            </span>
            {privacy && <Check size={15} className="shrink-0 text-ink" />}
          </button>
          {availableLists.length > 0 && (
            <>
              <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                {t("Custom lists")}
              </div>
              {availableLists.map((name) => {
                const included = entryLists.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => void toggleList(name)}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-[13.5px] transition-colors ${
                      included ? "text-ink" : "text-ink-muted hover:bg-elevated/60 hover:text-ink"
                    }`}
                  >
                    <span className="truncate">{name}</span>
                    {included && <Check size={15} className="shrink-0 text-ink" />}
                  </button>
                );
              })}
            </>
          )}
          <div className="my-1 h-px bg-edge-soft" />
          <button
            type="button"
            onClick={() => void remove()}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-start text-[13.5px] text-ink-muted transition-colors hover:bg-danger/15 hover:text-danger"
          >
            <Trash2 size={14} />
            {t("Remove from list")}
          </button>
          {actionError && (
            <p role="alert" className="px-4 py-2 text-xs text-danger">
              {actionError}
            </p>
          )}
        </div>
      </AnchoredMenu>
    </>
  );
}
