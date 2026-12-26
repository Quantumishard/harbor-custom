import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, FileVideo, Play, Plus, Trash2 } from "../icons";
import { useT } from "@/lib/i18n";
import { Dropdown } from "@/components/dropdown";
import { ambientVideoProps } from "@/lib/ambient-video";
import { useSettings } from "@/lib/settings";
import {
  activeScreensaverMedia,
  newScreensaverMedia,
  pickScreensaverFiles,
  previewScreensaver,
  screensaverThumbnailSrc,
} from "@/lib/screensaver/media";
import { SCREENSAVER_ROTATION_OPTIONS, type ScreensaverMedia } from "@/lib/settings/types";
import { ROW_ACTION, ROW_ACTION_DANGER, ROW_ACTION_PRIMARY, SettingRow } from "../kit";

export function ScreensaverMediaManager() {
  const t = useT();
  const { settings, update } = useSettings();
  const [busy, setBusy] = useState(false);
  const list = settings.screensaverMedia;
  const active = activeScreensaverMedia(list, settings.screensaverMediaId);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const add = async () => {
    setBusy(true);
    try {
      const paths = await pickScreensaverFiles();
      const latest = settingsRef.current;
      const seen = new Set(latest.screensaverMedia.map((item) => item.path));
      const fresh: ScreensaverMedia[] = [];
      for (const item of paths.map(newScreensaverMedia)) {
        if (!item || seen.has(item.path)) continue;
        seen.add(item.path);
        fresh.push(item);
      }
      if (fresh.length === 0) return;
      const latestActive = activeScreensaverMedia(
        latest.screensaverMedia,
        latest.screensaverMediaId,
      );
      update({
        screensaverMedia: [...latest.screensaverMedia, ...fresh],
        screensaverMediaId: latestActive ? latest.screensaverMediaId : fresh[0].id,
      });
    } catch (error) {
      console.error("Failed to add screensaver media", error);
    } finally {
      setBusy(false);
    }
  };

  const remove = (id: string) => {
    const latest = settingsRef.current;
    const next = latest.screensaverMedia.filter((m) => m.id !== id);
    update({
      screensaverMedia: next,
      screensaverMediaId:
        latest.screensaverMediaId === id ? (next[0]?.id ?? null) : latest.screensaverMediaId,
    });
  };

  const move = (index: number, direction: -1 | 1) => {
    const destination = index + direction;
    const latest = settingsRef.current;
    if (destination < 0 || destination >= latest.screensaverMedia.length) return;
    const next = [...latest.screensaverMedia];
    [next[index], next[destination]] = [next[destination], next[index]];
    update({ screensaverMedia: next });
  };

  return (
    <SettingRow
      wide
      icon={<FileVideo size={18} strokeWidth={2} />}
      label={t("Your screensavers")}
      desc={t(
        "Add videos, GIFs, or images from this computer. Videos loop with the sound off, and everything fills the screen.",
      )}
    >
      <div className="flex w-full flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-elevated px-3 py-2.5 ring-1 ring-edge-soft">
          <span className="text-[14.5px] font-medium text-ink">{t("Change interval")}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={settings.screensaverShuffle}
              disabled={list.length < 2}
              onClick={() => update({ screensaverShuffle: !settings.screensaverShuffle })}
              className={`${ROW_ACTION} disabled:cursor-not-allowed disabled:opacity-30 ${
                settings.screensaverShuffle ? "!bg-accent !text-canvas" : ""
              }`}
            >
              {t("Shuffle")}
            </button>
            <Dropdown
              value={String(settings.screensaverRotationSec)}
              disabled={list.length < 2}
              onChange={(value) =>
                update({
                  screensaverRotationSec: Number(value) as typeof settings.screensaverRotationSec,
                })
              }
              options={SCREENSAVER_ROTATION_OPTIONS.map((seconds) => ({
                value: String(seconds),
                label: seconds === 0 ? t("Static (no rotation)") : formatDuration(seconds, t),
              }))}
            />
          </div>
        </div>
        {list.length === 0 && (
          <p className="text-[14.5px] text-ink-subtle">
            {t("Nothing added yet. The default screensaver plays until you add one.")}
          </p>
        )}
        {list.map((m, index) => (
          <MediaRow
            key={m.id}
            media={m}
            inUse={active?.id === m.id}
            onUse={() => update({ screensaverMediaId: m.id })}
            onMoveUp={() => move(index, -1)}
            onMoveDown={() => move(index, 1)}
            canMoveUp={index > 0}
            canMoveDown={index < list.length - 1}
            onRemove={() => remove(m.id)}
          />
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy}
            className={ROW_ACTION_PRIMARY}
          >
            <Plus size={18} strokeWidth={2.2} />
            {t("Add video, GIF, or image")}
          </button>
          {active && (
            <button type="button" onClick={previewScreensaver} className={ROW_ACTION}>
              <Play size={18} strokeWidth={2.2} />
              {t("Try it now")}
            </button>
          )}
        </div>
      </div>
    </SettingRow>
  );
}

function MediaRow({
  media,
  inUse,
  onUse,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  onRemove,
}: {
  media: ScreensaverMedia;
  inUse: boolean;
  onUse: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onRemove: () => void;
}) {
  const t = useT();
  const src = screensaverThumbnailSrc(media.path, media.kind);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const kind = media.kind === "video" ? t("Video") : media.kind === "gif" ? t("GIF") : t("Image");
  return (
    <div
      className={`flex items-center gap-3 rounded-[10px] bg-elevated px-3 py-2 ring-1 ${
        inUse ? "ring-accent/50" : "ring-edge-soft"
      }`}
    >
      <span className="h-10 w-[68px] shrink-0 overflow-hidden rounded-[6px] bg-canvas">
        {!src || thumbnailFailed ? (
          <span className="flex h-full items-center justify-center px-1 text-center text-[10px] text-ink-subtle">
            {t("Media unavailable")}
          </span>
        ) : media.kind === "video" ? (
          <video
            src={`${src}#t=0.001`}
            muted
            preload="metadata"
            onError={() => setThumbnailFailed(true)}
            {...ambientVideoProps}
            className="h-full w-full object-cover"
          />
        ) : (
          <img
            src={src}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setThumbnailFailed(true)}
            className="h-full w-full object-cover"
          />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14.5px] font-medium text-ink">{media.name}</span>
        <span className="text-[12.5px] text-ink-subtle">
          {inUse ? t("{kind} · In use", { kind }) : kind}
        </span>
      </span>
      {!inUse && (
        <button
          type="button"
          onClick={onUse}
          aria-label={t("Use {name}", { name: media.name })}
          title={t("Use {name}", { name: media.name })}
          className={ROW_ACTION}
        >
          {t("Use")}
        </button>
      )}
      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onMoveUp}
          disabled={!canMoveUp}
          aria-label={t("Move up")}
          title={t("Move up")}
          className={`${ROW_ACTION} h-9 w-9 !px-0 disabled:cursor-not-allowed disabled:opacity-30`}
        >
          <ArrowUp size={16} strokeWidth={2.2} />
        </button>
        <button
          type="button"
          onClick={onMoveDown}
          disabled={!canMoveDown}
          aria-label={t("Move down")}
          title={t("Move down")}
          className={`${ROW_ACTION} h-9 w-9 !px-0 disabled:cursor-not-allowed disabled:opacity-30`}
        >
          <ArrowDown size={16} strokeWidth={2.2} />
        </button>
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={t("Remove {name}", { name: media.name })}
        title={t("Remove")}
        className={ROW_ACTION_DANGER}
      >
        <Trash2 size={18} strokeWidth={2.2} />
      </button>
    </div>
  );
}

function formatDuration(seconds: number, t: ReturnType<typeof useT>): string {
  return seconds >= 60 ? t("{n} min", { n: seconds / 60 }) : t("{n} sec", { n: seconds });
}
