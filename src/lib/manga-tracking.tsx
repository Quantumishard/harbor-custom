import { useEffect } from "react";
import { useInstallFeatures } from "@/lib/features/install";
import {
  listMangaProgress,
  subscribeMangaProgress,
  type MangaProgressEntry,
} from "@/lib/manga-progress";
import {
  anilistMangaAuthed,
  anilistMangaAccount,
  pushAnilistManga,
  type MangaPushOutcome,
} from "@/lib/manga/tracking-anilist";
import { malMangaAuthed, malMangaAccount, pushMalManga } from "@/lib/manga/tracking-mal";
import { emitMangaSync, type MangaTracker } from "@/lib/manga/sync";
import { getMangaMatchEntry, getMangaMatchTitle, normalizeTitle } from "@/lib/manga-match";
import { getMangaReading, subscribeMangaReading } from "@/lib/manga-reading-state";
import { useProfiles } from "@/lib/profiles";

const PUSH_TIMEOUT_MS = 20_000;
const RETRY_MS = 30_000;

// Trackers accept whole chapters. Never round a fractional chapter up or
// interpret a label such as "10 extra" as a numeric chapter.
export function candidateChapter(entry: MangaProgressEntry): number | null {
  if (entry.upNext) return null;
  const raw = entry.chapterNumber?.trim();
  if (!raw || !/^\d+(?:\.\d+)?$/.test(raw)) return null;
  const chapter = Math.floor(Number(raw));
  if (!Number.isSafeInteger(chapter) || chapter < 1) return null;
  if (entry.completed === true) return chapter;
  return entry.totalPages > 0 && entry.page / entry.totalPages >= 0.8 ? chapter : null;
}

const trackerDependencies = {
  listMangaProgress,
  subscribeMangaProgress,
  getMangaReading,
  subscribeMangaReading,
  anilistMangaAuthed,
  malMangaAuthed,
  anilistMangaAccount,
  malMangaAccount,
  getMangaMatchEntry,
  getMangaMatchTitle,
  pushAnilistManga,
  pushMalManga,
  emitMangaSync,
};

export function startMangaTracking(pid: string, deps = trackerDependencies): () => void {
  const {
    listMangaProgress,
    subscribeMangaProgress,
    getMangaReading,
    subscribeMangaReading,
    anilistMangaAuthed,
    malMangaAuthed,
    anilistMangaAccount,
    malMangaAccount,
    getMangaMatchEntry,
    getMangaMatchTitle,
    pushAnilistManga,
    pushMalManga,
    emitMangaSync,
  } = deps;
  const isReading = (entry: MangaProgressEntry) => getMangaReading()?.mangaId === entry.id;
  let active = true;
  // Key by confirmed tracker entry, not local chapter or edition. Serializing
  // writes prevents a slow older update from racing a newer one.
  const confirmed = new Map<string, number>();
  const retryAt = new Map<string, number>();
  const inflight = new Map<
    string,
    {
      controller: AbortController;
      entry: MangaProgressEntry;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const accountFor = (tracker: MangaTracker) =>
    tracker === "anilist" ? anilistMangaAccount() : malMangaAccount();

  function tick() {
    if (!active) return;
    if (retryTimer !== undefined) {
      clearTimeout(retryTimer);
      retryTimer = undefined;
    }
    // Closing the reader or enabling private reading clears live reading
    // state. Abort pending checks and never issue a new mutation afterward.
    for (const job of inflight.values()) {
      if (!isReading(job.entry)) job.controller.abort();
    }
    const trackers: MangaTracker[] = [];
    if (anilistMangaAuthed()) trackers.push("anilist");
    if (malMangaAuthed()) trackers.push("mal");
    if (!trackers.length) return;
    let nextRetry = Infinity;
    for (const entry of listMangaProgress(pid)) {
      if (!entry.title || !isReading(entry)) continue;
      const chapter = candidateChapter(entry);
      if (chapter == null) continue;
      const titleKey = normalizeTitle(entry.title);
      for (const tracker of trackers) {
        const map = getMangaMatchEntry(pid, tracker, titleKey);
        if (!map?.confirmed || map.id == null) continue;
        const account = accountFor(tracker);
        if (account == null) continue;
        const key = JSON.stringify([tracker, account, map.id]);
        if (chapter <= (confirmed.get(key) ?? 0) || inflight.has(key)) continue;
        const due = retryAt.get(key) ?? 0;
        if (due > Date.now()) {
          nextRetry = Math.min(nextRetry, due);
          continue;
        }
        void push(tracker, entry, chapter, titleKey, map.id, key, account);
      }
    }
    if (Number.isFinite(nextRetry))
      retryTimer = setTimeout(tick, Math.max(1, nextRetry - Date.now()));
  }

  async function push(
    tracker: MangaTracker,
    entry: MangaProgressEntry,
    chapter: number,
    titleKey: string,
    id: string,
    key: string,
    account: string,
  ) {
    const controller = new AbortController();
    let timedOut = false;
    let announced = false;
    const displayTitle = getMangaMatchTitle(pid, tracker, titleKey) ?? entry.title;
    const valid = () =>
      active &&
      isReading(entry) &&
      accountFor(tracker) === account &&
      getMangaMatchEntry(pid, tracker, titleKey)?.id === id;
    let finishTimeout!: (outcome: MangaPushOutcome) => void;
    const deadline = new Promise<MangaPushOutcome>((resolve) => {
      finishTimeout = resolve;
    });
    controller.signal.addEventListener(
      "abort",
      () => {
        finishTimeout({ result: timedOut ? "error" : "cancelled", id: null });
      },
      { once: true },
    );
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      finishTimeout({ result: "error", id: null });
    }, PUSH_TIMEOUT_MS);
    inflight.set(key, { controller, entry, timer });
    const options = {
      signal: controller.signal,
      beforeWrite: () => {
        if (!valid() || controller.signal.aborted) return false;
        announced = true;
        emitMangaSync(tracker, { kind: "syncing", title: displayTitle, chapter });
        return true;
      },
    };
    let outcome: MangaPushOutcome;
    try {
      outcome = await Promise.race([
        deadline,
        tracker === "anilist"
          ? pushAnilistManga(entry.title, chapter, id, options)
          : pushMalManga(entry.title, chapter, id, options),
      ]);
    } catch {
      outcome = { result: "error", id: null };
    } finally {
      clearTimeout(timer);
      inflight.delete(key);
    }
    if (!active) {
      if (announced) emitMangaSync(tracker, { kind: "idle", title: displayTitle });
      return;
    }
    if (accountFor(tracker) !== account) {
      if (announced) emitMangaSync(tracker, { kind: "idle", title: displayTitle });
      tick();
      return;
    }
    if (outcome.result === "synced" || outcome.result === "noop") {
      // Remote progress is authoritative for this reading session. In
      // particular a chapter-20 check can discover chapter 50 already read.
      confirmed.set(key, Math.max(confirmed.get(key) ?? 0, outcome.progress ?? chapter));
      retryAt.delete(key);
      if (outcome.result === "synced" && valid())
        emitMangaSync(tracker, { kind: "ok", title: displayTitle, chapter });
      else if (announced) emitMangaSync(tracker, { kind: "idle", title: displayTitle });
    } else if (
      (!controller.signal.aborted || timedOut) &&
      valid() &&
      outcome.result !== "cancelled"
    ) {
      retryAt.set(key, Date.now() + (outcome.result === "title-miss" ? 5 * 60_000 : RETRY_MS));
      emitMangaSync(tracker, {
        kind: "error",
        title: displayTitle,
        error: outcome.result === "title-miss" ? "title-miss" : "unreachable",
      });
    } else if (announced) {
      emitMangaSync(tracker, { kind: "idle", title: displayTitle });
    }
    // Process a later chapter that arrived while the first was in flight.
    tick();
  }

  tick();
  const offProgress = subscribeMangaProgress(tick);
  const offReading = subscribeMangaReading(tick);
  return () => {
    active = false;
    offProgress();
    offReading();
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    for (const job of inflight.values()) {
      clearTimeout(job.timer);
      job.controller.abort();
    }
    inflight.clear();
  };
}

export function MangaTrackingRunner() {
  const { activeId } = useProfiles();
  const mangaInstalled = useInstallFeatures().manga;
  useEffect(() => {
    if (!mangaInstalled) return;
    return startMangaTracking(activeId ?? "default");
  }, [activeId, mangaInstalled]);
  return null;
}
