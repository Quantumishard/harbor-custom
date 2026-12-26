import { isNuvioProviderActive } from "@/lib/active-profile-id";
import { libraryGetOneStrict, libraryPut, type LibraryItem } from "@/lib/stremio";
import { withItemLock } from "@/lib/stremio-item-lock";
import { sendOlder } from "@/lib/stremio-write-queue";

/**
 * Changes the record of a title when it is its turn, and fails when Stremio does not take that.
 * `assertCurrent` can still call it off by then.
 */
async function changeBookmark(
  authKey: string,
  id: string,
  change: (existing: LibraryItem | null, now: string) => LibraryItem | null,
  assertCurrent?: () => void,
): Promise<void> {
  if (isNuvioProviderActive()) return;
  await withItemLock(id, async () => {
    assertCurrent?.();
    if (!(await sendOlder(authKey, id))) throw new Error("stremio: an older change still waits");
    const item = change(await libraryGetOneStrict(authKey, id), new Date().toISOString());
    if (item) await libraryPut(authKey, item);
  });
}

export async function saveStremioBookmark(
  authKey: string,
  id: string,
  input: { type?: string; name?: string; poster?: string },
  assertCurrent?: () => void,
): Promise<void> {
  const save = (existing: LibraryItem | null, now: string) => {
    if (existing && !existing.removed && !existing.temp) return null;
    if (existing) return { ...existing, removed: false, temp: false, _mtime: now };
    const type =
      input.type === "series" || input.type === "tv" || input.type === "channel"
        ? "series"
        : "movie";
    const item = {
      _id: id,
      name: input.name ?? "",
      type,
      poster: input.poster ?? null,
      posterShape: "poster",
      removed: false,
      temp: false,
      _ctime: now,
      _mtime: now,
      state: {
        lastWatched: null,
        timeWatched: 0,
        timeOffset: 0,
        overallTimeWatched: 0,
        timesWatched: 0,
        flaggedWatched: 0,
        duration: 0,
        video_id: null,
        watched: null,
        lastVidReleased: null,
        noNotif: false,
      },
      behaviorHints: { defaultVideoId: null, featuredVideoId: null, hasScheduledVideos: false },
    };
    return item as unknown as LibraryItem;
  };
  await changeBookmark(authKey, id, save, assertCurrent);
}

export async function removeStremioBookmark(
  authKey: string,
  id: string,
  assertCurrent?: () => void,
): Promise<void> {
  const remove = (existing: LibraryItem | null, now: string) => {
    if (!existing || existing.removed) return null;
    // Removing a bookmark keeps playback/history, like a title watched without saving it.
    return { ...existing, removed: true, temp: true, _mtime: now };
  };
  await changeBookmark(authKey, id, remove, assertCurrent);
}
