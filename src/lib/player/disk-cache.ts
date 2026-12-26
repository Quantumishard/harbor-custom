import type { Settings } from "@/lib/settings/types";

export type DiskCacheSettings = Pick<
  Settings,
  "playerDiskCache" | "playerDiskCacheDir" | "playerDiskCacheMaxGb"
>;

export type MpvDiskCache = { dir: string; maxBytes: number };

type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

const GIB = 1024 ** 3;
export const DISK_CACHE_SIZES_GB = [2, 5, 10, 20, 50] as const;
export const DISK_CACHE_DEFAULT_GB = 5;

function sizeGb(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.min(100, value) : DISK_CACHE_DEFAULT_GB;
}

/** What mpv_start receives; null keeps the RAM-only buffer. */
export function mpvDiskCache(s: DiskCacheSettings): MpvDiskCache | null {
  if (!s.playerDiskCache) return null;
  return {
    dir: s.playerDiskCacheDir.trim(),
    maxBytes: Math.round(sizeGb(s.playerDiskCacheMaxGb) * GIB),
  };
}

const sameFolder = (a: string, b: string) => {
  const norm = (p: string) => p.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return norm(a) === norm(b);
};

/** Folder (empty string = default) whose cache must go after a change, or null when none. */
export function diskCacheFolderToClear(
  prev: DiskCacheSettings,
  next: DiskCacheSettings,
): string | null {
  if (!prev.playerDiskCache) return null;
  if (!next.playerDiskCache) return prev.playerDiskCacheDir;
  return sameFolder(prev.playerDiskCacheDir, next.playerDiskCacheDir)
    ? null
    : prev.playerDiskCacheDir;
}

async function tauriInvoke(command: string, args: Record<string, unknown>): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(command, args);
}

/** Applies a disk cache settings change and removes the cache folder it leaves behind. */
export async function changeDiskCache(
  current: DiskCacheSettings,
  patch: Partial<DiskCacheSettings>,
  update: (patch: Partial<DiskCacheSettings>) => void,
  call: Invoke = tauriInvoke,
): Promise<void> {
  update(patch);
  const dir = diskCacheFolderToClear(current, { ...current, ...patch });
  if (dir === null) return;
  try {
    await call("clear_playback_disk_cache", { dir: dir.trim() || null });
  } catch (error) {
    console.warn("[disk-cache] could not remove the cache folder", error);
  }
}

/** The legacy cleanup removes `<dir>/harbor-playback-cache`; skip that while the disk cache writes there. */
export function legacyCleanupDeletesActiveCache(
  s: DiskCacheSettings & Pick<Settings, "playbackCacheDir">,
): boolean {
  return (
    s.playerDiskCache &&
    !!s.playerDiskCacheDir.trim() &&
    sameFolder(s.playbackCacheDir, s.playerDiskCacheDir)
  );
}
