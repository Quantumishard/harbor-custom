import { isAndroid } from "@/lib/platform";
import { useEffect, useState } from "react";
import { appCacheDir, join } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { Dropdown } from "@/components/dropdown";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { allowFsPaths } from "@/lib/fs-scope";
import {
  changeDiskCache,
  DISK_CACHE_DEFAULT_GB,
  DISK_CACHE_SIZES_GB,
  type DiskCacheSettings,
} from "@/lib/player/disk-cache";
import { FolderOpen, HardDrive, RotateCcw } from "../icons";
import { Section, ToggleRow } from "../shared";
import { ROW_ACTION, SettingRow } from "../kit";

function useResolvedCacheDir(custom: string): string {
  const [resolved, setResolved] = useState<{ custom: string; dir: string } | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      const dir = custom
        ? await join(custom, "harbor-playback-cache")
        : await join(await appCacheDir(), "mpv-cache");
      if (active) setResolved({ custom, dir });
    })().catch(() => {});
    return () => {
      active = false;
    };
  }, [custom]);
  return resolved?.custom === custom ? resolved.dir : "";
}

export function DiskCacheSection() {
  const { settings, update } = useSettings();
  const t = useT();
  const [error, setError] = useState("");
  const enabled = settings.playerDiskCache;
  const custom = settings.playerDiskCacheDir;
  const path = useResolvedCacheDir(custom);
  const maxGb = settings.playerDiskCacheMaxGb || DISK_CACHE_DEFAULT_GB;
  const change = (patch: Partial<DiskCacheSettings>) =>
    void changeDiskCache(settings, patch, update);

  const choose = async () => {
    setError("");
    try {
      const picked = await open({ directory: true, defaultPath: custom || undefined });
      if (typeof picked !== "string") return;
      await allowFsPaths([picked]);
      change({ playerDiskCacheDir: picked });
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <Section
      title={t("Disk cache")}
      subtitle={t(
        "Buffer streams in a folder on disk instead of memory. Useful on low-memory computers or for big remuxes. Off keeps buffering in memory.",
      )}
    >
      <ToggleRow
        label={t("Cache streams on disk")}
        sub={t(
          "mpv writes buffered video to the cache folder, up to the size limit. The folder is emptied when Harbor closes and removed when you turn this off. Applies when playback restarts.",
        )}
        leading={<HardDrive size={18} strokeWidth={2.2} />}
        value={enabled}
        onChange={(v) => change({ playerDiskCache: v })}
      />
      {enabled && (
        <>
          <SettingRow
            label={t("Cache size limit")}
            desc={t("Maximum disk space used for one video's cache, ahead and behind.")}
          >
            <Dropdown
              value={String(maxGb)}
              onChange={(v) => change({ playerDiskCacheMaxGb: Number(v) })}
              className="w-[200px] max-w-full"
              options={[
                ...DISK_CACHE_SIZES_GB.map((gb) => ({
                  value: String(gb),
                  label: t("{n} GB", { n: gb }),
                })),
                ...(DISK_CACHE_SIZES_GB.some((gb) => gb === maxGb)
                  ? []
                  : [{ value: String(maxGb), label: t("{n} GB", { n: maxGb }) }]),
              ]}
            />
          </SettingRow>
          {!isAndroid() && (
            <SettingRow
              wide
              icon={<FolderOpen size={18} />}
              label={t("Disk cache folder")}
              desc={t(
                "Pick a drive with room to spare. Harbor only writes inside its own subfolder.",
              )}
            >
              <div className="flex min-w-0 flex-col gap-3">
                <span
                  dir="ltr"
                  className="break-all font-mono text-[15.5px] leading-[22px] text-ink-muted"
                >
                  {path || t("Default app cache folder")}
                </span>
                <span className="flex flex-wrap items-center gap-2.5">
                  <button type="button" onClick={() => void choose()} className={ROW_ACTION}>
                    <FolderOpen size={16} strokeWidth={2.2} />
                    {t("Choose folder")}
                  </button>
                  {custom && (
                    <button
                      type="button"
                      onClick={() => {
                        setError("");
                        change({ playerDiskCacheDir: "" });
                      }}
                      className={ROW_ACTION}
                    >
                      <RotateCcw size={16} strokeWidth={2.2} />
                      {t("Reset to default")}
                    </button>
                  )}
                </span>
                {error && (
                  <p role="alert" className="text-[15px] text-danger">
                    {error}
                  </p>
                )}
              </div>
            </SettingRow>
          )}
        </>
      )}
    </Section>
  );
}
