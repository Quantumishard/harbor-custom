import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { downloadAnime4k } from "@/lib/anime4k";
import { downloadShader } from "@/lib/shaders";
import { anime4kChain, type Anime4kMode, type Anime4kTier } from "@/lib/player/anime4k-modes";
import { setUiLanguage, type UiLanguage } from "@/lib/i18n";
import { useSettings, type StreamingService } from "@/lib/settings";
import { declineSportsConsent, resetSportsConsent } from "@/lib/sports/consent";
import type { Settings } from "@/lib/settings/types";
import { SFX } from "@/lib/sfx";
import { getThemeById } from "@/lib/theme";
import { nextBackgroundImage } from "@/lib/theme-background";
import { bpOverscan, setBpOverscan, subscribeBpOverscan } from "./bp-safe-area";

type Commit = (controlId: string, value: string) => void;

export type BpSettingsWriter = {
  settings: Settings;
  overscan: number;
  commit: Commit;
  /** Sound packs are auditioned on focus, so the module theme moves before any
   *  value is committed and has to be put back if the viewer walks away. */
  auditionSound: (value: string) => void;
};

export function useBpSettingsWriter(): BpSettingsWriter {
  const { settings, update, toggleStreaming } = useSettings();
  const overscan = useSyncExternalStore(subscribeBpOverscan, bpOverscan, bpOverscan);

  const commit = useCallback<Commit>(
    (id, value) => {
      const on = value === "on";
      if (id === "overscan") {
        const next = Number(value);
        setBpOverscan(next);
        update({ bigPictureOverscan: next });
        return;
      }
      if (id === "quality") {
        update({ posterQuality: value as Settings["posterQuality"] });
        return;
      }
      if (id === "backdrop") {
        update({ bigPictureMosaic: on });
        return;
      }
      if (id === "backdropZoom") {
        update({ bigPictureBackdropZoom: on });
        return;
      }
      if (id === "uiLanguage") {
        setUiLanguage(value as UiLanguage);
        update({ uiLanguage: value as UiLanguage });
        return;
      }
      if (id === "subSize") {
        update({ subFontSize: Number(value) });
        return;
      }
      if (id === "subLang") {
        const picked = settings.preferredSubLangs;
        update({
          preferredSubLangs: picked.includes(value)
            ? picked.filter((l) => l !== value)
            : [...picked, value],
        });
        return;
      }
      if (id === "engine") {
        update({ playerEngine: value as Settings["playerEngine"] });
        return;
      }
      if (id === "playbackSource") {
        update({ playbackSourcePreference: value as Settings["playbackSourcePreference"] });
        return;
      }
      if (id === "preferredMediaServer") {
        update({ preferredMediaServerId: value || null });
        return;
      }
      if (id === "hwdec") {
        update({ mpvHwdec: value as Settings["mpvHwdec"] });
        return;
      }
      if (id === "skipIntro") {
        update({ autoSkipIntro: on });
        return;
      }
      if (id === "autoNext") {
        update({ autoPlayNextEpisode: on });
        return;
      }
      if (id === "instantPlay") {
        update({ instantPlay: on });
        return;
      }
      if (id === "theme") {
        const { theme } = settings;
        const backgroundImage = nextBackgroundImage(
          theme.backgroundImage,
          getThemeById(theme.preset),
          getThemeById(value),
        );
        update({
          theme: { ...theme, preset: value as Settings["theme"]["preset"], backgroundImage },
        });
        return;
      }
      if (id === "homeMode") {
        update({ homeMode: value as Settings["homeMode"] });
        return;
      }
      if (id === "hideWatched") {
        update({ hideWatchedInCatalogs: on });
        return;
      }
      if (id === "christmas") {
        update({ christmasBanner: on ? "small" : "disabled" });
        return;
      }
      if (id === "service") {
        toggleStreaming(value as StreamingService);
        return;
      }
      if (id === "screensaver") {
        update({ screensaver: on });
        return;
      }
      if (id === "screensaverStyle") {
        if (value === "dark" || value === "custom" || value === "ambient")
          update({ screensaverStyle: value });
        return;
      }
      if (id === "saverClock") {
        update(
          settings.screensaverStyle === "dark"
            ? { screensaverDarkClock: on }
            : { screensaverCustomClock: on },
        );
        return;
      }
      if (id === "sound") {
        const next = value as Settings["bigPictureSound"];
        update({ bigPictureSound: next });
        SFX.setTheme(next);
        return;
      }
      if (id === "sportsTab") {
        if (on) resetSportsConsent();
        else declineSportsConsent();
        return;
      }
      if (id === "controller") {
        update({ tvNavigation: on });
        return;
      }
      if (id === "autoStart") update({ bigPictureAutoStart: on });
    },
    [
      settings.preferredSubLangs,
      settings.theme,
      settings.screensaverStyle,
      toggleStreaming,
      update,
    ],
  );

  const auditionSound = useCallback((value: string) => {
    SFX.setTheme(value as Settings["bigPictureSound"]);
    SFX.click();
  }, []);

  return { settings, overscan, commit, auditionSound };
}

export function useBpShaders() {
  const { settings, update } = useSettings();
  const [downloads, setDownloads] = useState<Record<string, "busy" | "failed" | undefined>>({});
  const pending = useRef(new Set<string>());
  const latest = useRef(settings);
  latest.current = settings;
  useEffect(() => {
    const active = pending.current;
    return () => active.clear();
  }, []);

  function anime(
    mode = latest.current.playerAnime4kMode as Anime4kMode,
    tier = latest.current.playerAnime4kTier as Anime4kTier,
    folder = latest.current.playerAnime4kFolder,
  ) {
    update({
      playerAnime4k: true,
      playerAnime4kOverride: "auto",
      playerAnime4kMode: mode,
      playerAnime4kTier: tier,
      playerAnime4kFolder: folder,
      playerAnime4kShaders: anime4kChain(folder, mode, tier),
    });
  }

  function shader(id: string, patch: Partial<Settings["playerShaders"][string]>) {
    const shaders = latest.current.playerShaders;
    const previous = shaders[id] ?? { enabled: false };
    const playerShaders = { ...shaders, [id]: { ...previous, ...patch } };
    // Two downloads can finish before React renders either update.
    latest.current = { ...latest.current, playerShaders };
    update({ playerShaders });
  }

  async function toggle(id: string, enabled: boolean) {
    const pack = id === "anime4k";
    const dir = pack ? settings.playerAnime4kFolder : settings.playerShaders[id]?.dir;
    if (pending.current.has(id)) return;
    if (!enabled || dir) {
      if (!pack) shader(id, { enabled });
      else if (enabled) anime();
      else update({ playerAnime4k: false });
      return;
    }
    pending.current.add(id);
    setDownloads((state) => ({ ...state, [id]: "busy" }));
    try {
      const folder = await (pack ? downloadAnime4k() : downloadShader(id));
      if (!pending.current.delete(id)) return;
      if (pack) anime(undefined, undefined, folder);
      else shader(id, { enabled: true, dir: folder });
      setDownloads((state) => ({ ...state, [id]: undefined }));
    } catch {
      if (pending.current.delete(id)) setDownloads((state) => ({ ...state, [id]: "failed" }));
    }
  }

  return { anime, shader, toggle, downloads };
}
