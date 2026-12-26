import { invoke } from "@tauri-apps/api/core";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { applyTheme, isKnownPreset, nextColorTheme } from "@/lib/theme";
import { rememberHomeColors } from "@/lib/boot-splash/hints";
import { applyAppIcon } from "@/lib/app-icon";
import { getCustomThemes, subscribeCustomThemes } from "@/lib/custom-themes";
import { loadBgImage, saveBgImage } from "@/lib/theme-storage";
import { effectiveTmdbLanguage, setTmdbLanguage } from "@/lib/providers/tmdb/tmdb-client";
import { setPosterBaseUrl, setPosterLanguage } from "@/lib/providers/rpdb";
import { setMdblistBatchKey } from "@/lib/providers/mdblist-batch";
import { setUiLanguage } from "@/lib/i18n";
import { makeSafeTauriUnlisten } from "@/lib/tauri-unlisten";
import { noteNotify } from "./render-cause";
import { readSettingsFile, writeSettingsFile } from "./settings/file-store";
import { torrentEngineSetEnabled } from "./torrent/local-engine";
import { loadFontData, saveFontData } from "./font-storage";
import { isRemovedBuiltinAvatar } from "./avatars/catalog";
import { isLinuxDesktop, isAndroid } from "@/lib/platform";
import { setWebviewZoom } from "@/lib/webview-zoom";
import { svpApply } from "@/lib/svp";
import { legacyCleanupDeletesActiveCache } from "@/lib/player/disk-cache";
import {
  forkToProfile,
  loadEffective,
  persistEffective,
  readActiveSource,
  readSettingsSecrets,
  changeStoredSettings,
  hasSharedSettings,
  recoverSettingsFile,
  seedSharedFromLegacy,
  sourceKeyFor,
  writeSettingsSecrets,
} from "./settings/profile-store";
import { changedSecrets, mergeSecrets } from "./settings/secret-fields";
import { setTmdbKey } from "./settings/tmdb-key";
import { setActiveAdultFilter } from "./addons-store/adult-filter";
import {
  flushSecrets,
  getSecretsWriteStatus,
  subscribeSecretsSettled,
  subscribeSecretsWriteStatus,
} from "./secret-store";
import type { Settings, StreamingService } from "./settings/types";
import { mergeRecoveredSettings, recoveryMatchesSource } from "./settings/recovery";
import { markSectionDirty } from "./profile-sync/scheduler";
import { configureLayoutStore } from "./layout-sync/store";
import { settingsOwner } from "./layout-sync/owner";
import { sectionsForPatch } from "./settings-sync/dirty";
import { notePaidEdits } from "./account/secret-edits";
import { noteKeyEdits } from "./settings-sync/synced-keys";
import { startTrayMenuBridge, type TrayMenuBridge } from "./tray-menu-bridge";
import { setCurrentWatchedThresholds } from "./watched-threshold";
import { setDownloadUpscalePolicy } from "./manga/upscale/download-policy";

export type {
  ContentCategory,
  ContentFilters,
  Settings,
  StreamingService,
  StreamPriorityEntry,
  WebhookTrigger,
} from "./settings/types";

type SettingsValue = {
  settings: Settings;
  torrentEnginePolicyPending: boolean;
  torrentEnginePolicyError: boolean;
  update: (patch: Partial<Settings>) => void;
  toggleStreaming: (s: StreamingService) => void;
  switchProfile: (profileId: string, linked: boolean) => void;
  setSettingsLinked: (linked: boolean) => void;
};

const Ctx = createContext<SettingsValue | null>(null);

/** The first start has settings before it has a profile. What is changed then is for who comes. */
const NOBODY_YET = "default";

export function SettingsEditorProvider({
  settings,
  update,
  children,
}: Pick<SettingsValue, "settings" | "update"> & { children: ReactNode }) {
  return (
    <Ctx.Provider
      value={{
        settings,
        update,
        torrentEnginePolicyPending: false,
        torrentEnginePolicyError: false,
        toggleStreaming: () => {},
        switchProfile: () => {},
        setSettingsLinked: () => {},
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function SettingsProvider({
  children,
  syncTorrentEnginePolicy = false,
  preserveStoredHarborCursor = false,
}: {
  children: ReactNode;
  syncTorrentEnginePolicy?: boolean;
  preserveStoredHarborCursor?: boolean;
}) {
  const sourceRef = useRef({ profileId: NOBODY_YET, linked: true });
  const [settings, setSettings] = useState<Settings>(() => {
    seedSharedFromLegacy();
    const src = readActiveSource();
    sourceRef.current = src;
    const s = loadEffective(src.profileId, src.linked);
    setUiLanguage(s.uiLanguage, s.region);
    return s;
  });
  setCurrentWatchedThresholds(settings);
  setDownloadUpscalePolicy({
    enabled: settings.mangaUpscaleEnabled && settings.mangaPreUpscaleDownloads,
    keepUpscaledOnly: settings.mangaKeepUpscaledOnly,
    quality: settings.mangaUpscaleQuality,
    autoDownload: settings.mangaUpscaleAutoDownload,
  });
  const [settingsReady, setSettingsReady] = useState(false);
  const settingsReadyRef = useRef(settingsReady);
  useEffect(() => {
    settingsReadyRef.current = settingsReady;
  }, [settingsReady]);
  const [torrentEnginePolicyPending, setTorrentEnginePolicyPending] = useState(false);
  const [torrentEnginePolicyError, setTorrentEnginePolicyError] = useState(false);
  const settingsRef = useRef(settings);
  const svpAppliedTargetRef = useRef<string | null>(null);
  const trayBridgeRef = useRef<TrayMenuBridge | null>(null);
  const [trayPrefsReady, setTrayPrefsReady] = useState(false);
  const [trayListenersReady, setTrayListenersReady] = useState(false);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    setUiLanguage(settings.uiLanguage, settings.region);
  }, [settings.uiLanguage, settings.region]);

  setTmdbLanguage(settings.tmdbLanguage);
  setTmdbKey(settings.tmdbKey);
  setPosterLanguage(settings.tmdbImageLangs, settings.tmdbLanguage, settings.uiLanguage);

  const lastSavedImageRef = useRef<{ profileId: string; image: string | null }>({
    profileId: sourceRef.current.profileId,
    image: null,
  });

  useEffect(() => {
    let cancelled = false;
    const activeId = sourceRef.current.profileId;
    void loadBgImage(activeId).then((img) => {
      if (cancelled || !img || sourceRef.current.profileId !== activeId) return;
      lastSavedImageRef.current = { profileId: activeId, image: img };
      setSettings((s) =>
        s.theme.backgroundImage ? s : { ...s, theme: { ...s.theme, backgroundImage: img } },
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const started = { profileId: sourceRef.current.profileId, linked: sourceRef.current.linked };
    const initial = settingsRef.current;
    void readSettingsFile().then((raw) => {
      if (cancelled) return;
      // A profile switch while the disk read is in flight makes the file belong to
      // the previous profile; loading it into the new one would cross accounts.
      if (!recoveryMatchesSource(started, sourceRef.current)) {
        setSettingsReady(true);
        return;
      }
      const recovered = recoverSettingsFile(raw, started.profileId, started.linked);
      if (recovered) {
        setSettings((current) => mergeRecoveredSettings(recovered, current, initial));
      }
      setSettingsReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Remove the app-owned subfolder from a custom playback cache chosen in an
  // older version. The path stays until cleanup succeeds, so an offline drive
  // is retried on the next launch instead of being forgotten.
  const legacyCleanupBlocked = legacyCleanupDeletesActiveCache(settings);
  useEffect(() => {
    const dir = settings.playbackCacheDir;
    if (!settingsReady || !dir || !("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    // While the opt-in disk cache writes to that subfolder, forget the legacy path without deleting it.
    const cleanup = legacyCleanupBlocked
      ? Promise.resolve()
      : invoke("cleanup_legacy_playback_cache", { dir });
    void cleanup
      .then(() => {
        if (!cancelled) {
          setSettings((s) => (s.playbackCacheDir ? { ...s, playbackCacheDir: "" } : s));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [settingsReady, settings.playbackCacheDir, legacyCleanupBlocked]);

  useEffect(() => {
    setSettings((s) => (isRemovedBuiltinAvatar(s.harborAvatar) ? { ...s, harborAvatar: null } : s));
  }, []);

  useEffect(() => {
    const activeId = sourceRef.current.profileId;
    const img = settings.theme.backgroundImage;
    if (
      lastSavedImageRef.current.profileId === activeId &&
      lastSavedImageRef.current.image === img
    ) {
      return;
    }
    lastSavedImageRef.current = { profileId: activeId, image: img };
    void saveBgImage(img, activeId);
  }, [settings.theme.backgroundImage]);

  // Settling merges stored secrets (store wins) and bumps the epoch, so one persist moves blob-only keys to the store.
  const [secretsEpoch, setSecretsEpoch] = useState(0);
  useEffect(
    () =>
      subscribeSecretsSettled(() => {
        const { profileId, linked } = sourceRef.current;
        setSettings((s) => mergeSecrets(s, readSettingsSecrets(profileId, linked)));
        setSecretsEpoch((n) => n + 1);
      }),
    [],
  );
  // The blob carries its secrets while secrets.json writes fail, so each change of write health re-persists it.
  useEffect(() => {
    let ok = getSecretsWriteStatus().ok;
    return subscribeSecretsWriteStatus(() => {
      if (getSecretsWriteStatus().ok === ok) return;
      ok = !ok;
      setSecretsEpoch((n) => (n === 0 ? 0 : n + 1));
    });
  }, []);
  // Secret edits reach the store only after settling and only within one scope, so a profile switch never copies keys.
  const secretBaselineRef = useRef<{ settings: Settings; scope: string } | null>(null);
  useEffect(() => {
    if (secretsEpoch === 0) return;
    const { profileId, linked } = sourceRef.current;
    const scope = sourceKeyFor(profileId, linked);
    const prev = secretBaselineRef.current;
    secretBaselineRef.current = { settings, scope };
    if (prev?.scope !== scope) return;
    writeSettingsSecrets(profileId, linked, changedSecrets(prev.settings, settings));
  }, [settings, secretsEpoch]);
  // Leaving the page writes secrets.json at once, since the blob may already have dropped its copies.
  useEffect(() => {
    const flush = () => void flushSecrets();
    const onHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, []);

  useEffect(() => {
    if (!settingsReady) return;
    try {
      const { profileId, linked } = sourceRef.current;
      // Playback companions can save their own settings after the main window changes its cursor.
      let snapshot = settings;
      if (preserveStoredHarborCursor) {
        const { harborCursor, harborCursorScale } = loadEffective(profileId, linked);
        snapshot = { ...settings, harborCursor, harborCursorScale };
      }
      const json = persistEffective(snapshot, profileId, linked);
      void writeSettingsFile(json);
    } catch (e) {
      if (e instanceof DOMException && (e.name === "QuotaExceededError" || e.code === 22)) {
        console.warn("[settings] localStorage quota exceeded, dropping avatar");
        if (settings.harborAvatar != null) {
          setSettings((s) => ({ ...s, harborAvatar: null }));
        }
      }
    }
  }, [preserveStoredHarborCursor, settings, settingsReady, secretsEpoch]);

  // Apply the saved frame rate once per launch on Linux, so a vpy written by an
  // older choice matches the setting. Never launches SVP; failures stay silent.
  useEffect(() => {
    if (!settingsReady) return;
    const target = settings.svpTargetFps;
    if (!isLinuxDesktop() || !settings.playerSvp || !settings.svpVpyPath) return;
    if (svpAppliedTargetRef.current === target) return;
    svpAppliedTargetRef.current = target;
    void svpApply(target).catch(() => {});
  }, [settingsReady, settings.playerSvp, settings.svpVpyPath, settings.svpTargetFps]);

  useEffect(() => {
    if (!syncTorrentEnginePolicy || !settingsReady || !("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    setTorrentEnginePolicyPending(true);
    setTorrentEnginePolicyError(false);
    void torrentEngineSetEnabled(!settings.torrentsDisabled)
      .then(() => {
        if (!cancelled) setTorrentEnginePolicyPending(false);
      })
      .catch(() => {
        if (!cancelled) {
          setTorrentEnginePolicyPending(false);
          setTorrentEnginePolicyError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [settings.torrentsDisabled, settingsReady, syncTorrentEnginePolicy]);

  const tmdbLangRef = useRef<string | null>(null);
  useEffect(() => {
    const eff = effectiveTmdbLanguage();
    if (tmdbLangRef.current === null) {
      tmdbLangRef.current = eff;
      return;
    }
    if (tmdbLangRef.current === eff) return;
    tmdbLangRef.current = eff;
    window.location.reload();
  }, [settings.tmdbLanguage]);

  const imgLangRef = useRef<string | null>(null);
  useEffect(() => {
    const sig = settings.tmdbImageLangs.join(",");
    if (imgLangRef.current === null) {
      imgLangRef.current = sig;
      return;
    }
    if (imgLangRef.current === sig) return;
    imgLangRef.current = sig;
    const t = window.setTimeout(() => window.location.reload(), 1200);
    return () => window.clearTimeout(t);
  }, [settings.tmdbImageLangs]);

  // The first time before the layout effects: a part that measures itself there would do so in the
  // wrong look, and the browser would lay out the whole window twice. Later ones wait until a
  // window that shows a theme has put the old one back while it closed.
  const themeOnPage = useRef<Settings["theme"] | null>(null);
  useInsertionEffect(() => {
    if (themeOnPage.current) return;
    themeOnPage.current = settings.theme;
    applyTheme(settings.theme);
  }, [settings.theme]);
  useEffect(() => {
    if (themeOnPage.current !== settings.theme) {
      themeOnPage.current = settings.theme;
      applyTheme(settings.theme);
    }
    // The launch animation paints Home's colors before any module loads (index.html). Saved here
    // and not in applyTheme, which also shows theme previews that are not saved; main.tsx saves
    // them again at each start, once Kids mode and custom CSS have painted too. After the next
    // paint, when reading them no longer makes the browser style the page twice.
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(rememberHomeColors, 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [settings.theme]);

  useInsertionEffect(() => {
    document.documentElement.style.setProperty("--poster-radius", `${settings.posterRadius}px`);
  }, [settings.posterRadius]);

  useEffect(() => {
    const scale = settings.uiScale > 0 ? settings.uiScale : 1;
    const root = document.getElementById("root") as
      | (HTMLElement & { style: CSSStyleDeclaration & { zoom?: string } })
      | null;
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      void setWebviewZoom(scale).catch(() => {});
      if (root) root.style.zoom = scale !== 1 ? "1" : "";
    } else if (root) {
      root.style.zoom = scale !== 1 ? String(scale) : "";
    }
  }, [settings.uiScale]);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    const shouldServe = settings.serveWebUi || settings.remoteControlEnabled;
    void import("@tauri-apps/api/core").then(({ invoke }) => {
      if (shouldServe)
        invoke("web_serve_start", {
          webApp: settings.serveWebUi,
          remote: settings.remoteControlEnabled,
        }).catch(() => {});
      else invoke("web_serve_stop").catch(() => {});
    });
  }, [settings.serveWebUi, settings.remoteControlEnabled]);

  useEffect(() => {
    setPosterBaseUrl(settings.posterBaseUrl);
  }, [settings.posterBaseUrl]);

  useEffect(() => {
    setMdblistBatchKey(settings.mdblistKey);
  }, [settings.mdblistKey]);

  useEffect(() => {
    if (typeof document === "undefined" || !("fonts" in document)) return;
    const fonts = settings.customFonts ?? [];
    const desiredFamilies = new Set(fonts.map((f) => `harbor-font-${f.id}`));
    let cancelled = false;
    void (async () => {
      for (const f of fonts) {
        const family = `harbor-font-${f.id}`;
        let exists = false;
        document.fonts.forEach((ff) => {
          if (ff.family === family) exists = true;
        });
        if (exists) continue;
        const dataUrl = f.dataUrl ?? (await loadFontData(f.id));
        if (cancelled || !dataUrl) continue;
        try {
          const ff = new FontFace(family, `url(${dataUrl})`, { display: "swap" });
          const loaded = await ff.load();
          if (!cancelled) document.fonts.add(loaded);
        } catch (e) {
          console.warn("[fonts] failed to load", family, e);
        }
      }
    })();
    return () => {
      cancelled = true;
      const toRemove: FontFace[] = [];
      document.fonts.forEach((ff) => {
        if (ff.family.startsWith("harbor-font-") && !desiredFamilies.has(ff.family)) {
          toRemove.push(ff);
        }
      });
      for (const ff of toRemove) document.fonts.delete(ff);
    };
  }, [settings.customFonts]);

  // The files libass reads live outside React. A font import must still reach the
  // fonts directory when the user leaves Settings before the preview finishes loading.
  useEffect(() => {
    void import("@/lib/player/sub-font-install")
      .then(({ syncSubFontsToDisk }) => syncSubFontsToDisk(settings.customFonts ?? []))
      .catch((e) => console.warn("[fonts] could not sync fonts to disk for libass", e));
  }, [settings.customFonts]);

  useEffect(() => {
    const fam = settings.subFontFamily;
    if (!fam?.startsWith("custom:")) return;
    const id = fam.slice("custom:".length);
    if ((settings.customFonts ?? []).some((f) => f.id === id)) return;
    setSettings((s) => ({ ...s, subFontFamily: "inter" }));
  }, [settings.subFontFamily, settings.customFonts]);

  const fontMigratedRef = useRef(false);
  useEffect(() => {
    if (fontMigratedRef.current) return;
    const legacy = (settings.customFonts ?? []).filter((f) => f.dataUrl);
    if (legacy.length === 0) return;
    fontMigratedRef.current = true;
    void (async () => {
      const moved = new Set<string>();
      for (const f of legacy) {
        if (!f.dataUrl) continue;
        try {
          await saveFontData(f.id, f.dataUrl);
          moved.add(f.id);
        } catch (e) {
          console.warn("[fonts] keeping inline copy, IDB write failed for", f.id, e);
        }
      }
      if (moved.size === 0) return;
      setSettings((s) => ({
        ...s,
        customFonts: (s.customFonts ?? []).map((f) =>
          moved.has(f.id) ? { id: f.id, name: f.name, format: f.format } : f,
        ),
      }));
    })();
  }, [settings.customFonts]);

  useEffect(() => {
    void import("@/lib/privacy/blocklist").then(({ setTrackerBlocking }) => {
      setTrackerBlocking(settings.blockTrackers);
    });
    if (settingsReady && !isAndroid() && "__TAURI_INTERNALS__" in window) {
      void import("@tauri-apps/api/core")
        .then(({ invoke }) => invoke("privacy_set_enabled", { enabled: settings.blockTrackers }))
        .catch((error) => console.warn("Stream blocker preference could not be applied", error));
    }
  }, [settings.blockTrackers, settingsReady]);

  useEffect(() => {
    void import("@/lib/snapshots").then(({ setSnapshotRetentionDays }) => {
      setSnapshotRetentionDays(settings.cwSnapshotRetentionDays);
    });
  }, [settings.cwSnapshotRetentionDays]);

  useEffect(() => {
    void import("@/lib/feed/external-cw").then(({ setExternalCwSources }) => {
      setExternalCwSources({
        trakt: settings.cwSources?.trakt ?? true,
        simkl: settings.cwSources?.simkl ?? true,
        publicmetadb: settings.cwSources?.publicmetadb ?? false,
        nuvio: settings.accountProvider === "nuvio",
      });
    });
  }, [
    settings.cwSources?.trakt,
    settings.cwSources?.simkl,
    settings.cwSources?.publicmetadb,
    settings.accountProvider,
  ]);

  useEffect(() => {
    window.__harborStremioDeeplink = settings.stremioDeeplinkInstall;
    if (!("__TAURI_INTERNALS__" in window)) return;
    void import("@tauri-apps/api/core").then(({ invoke }) => {
      void invoke("deeplink_set_stremio", { enabled: settings.stremioDeeplinkInstall }).catch((e) =>
        console.warn("[harbor] deeplink_set_stremio failed", e),
      );
    });
  }, [settings.stremioDeeplinkInstall]);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => {
      getCurrentWindow()
        .setDecorations(settings.useNativeTitleBar)
        .catch((e) => console.warn("[harbor] setDecorations failed", e));
    });
  }, [settings.useNativeTitleBar]);

  useEffect(() => {
    void applyAppIcon(settings.customAppIcon);
  }, [settings.customAppIcon]);

  useEffect(() => {
    if (!settingsReady || !("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    void import("@tauri-apps/api/core").then(({ invoke }) => {
      if (cancelled) return;
      void invoke("tray_set_prefs", {
        prefs: {
          closeToTray: settings.closeToTray,
          alwaysOnTop: settings.trayAlwaysOnTop,
          pauseMinimized: settings.pauseMinimized,
          pauseUnfocused: settings.pauseUnfocused,
        },
      })
        .then(() => {
          if (!cancelled) setTrayPrefsReady(true);
        })
        .catch((e) => console.warn("[harbor] tray_set_prefs failed", e));
    });
    return () => {
      cancelled = true;
    };
  }, [
    settingsReady,
    settings.closeToTray,
    settings.trayAlwaysOnTop,
    settings.pauseMinimized,
    settings.pauseUnfocused,
  ]);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let cancelled = false;
    const unlisteners: Array<() => void> = [];
    const track = (rawUnlisten: () => void) => {
      const u = makeSafeTauriUnlisten(rawUnlisten);
      if (cancelled) u();
      else unlisteners.push(u);
    };
    void import("@tauri-apps/api/event").then(({ listen }) => {
      const prefs = listen<{
        closeToTray?: boolean;
        alwaysOnTop?: boolean;
        pauseMinimized?: boolean;
        pauseUnfocused?: boolean;
      }>("harbor://tray-prefs", (e) => {
        // The tray only sends the item that was toggled; absent fields keep
        // whatever the user has in Settings.
        const p = e.payload ?? {};
        setSettings((s) => ({
          ...s,
          closeToTray: p.closeToTray ?? s.closeToTray,
          trayAlwaysOnTop: p.alwaysOnTop ?? s.trayAlwaysOnTop,
          pauseMinimized: p.pauseMinimized ?? s.pauseMinimized,
          pauseUnfocused: p.pauseUnfocused ?? s.pauseUnfocused,
        }));
      }).then(track);
      const cycle = listen("harbor://cycle-theme", () => {
        setSettings((s) => ({
          ...s,
          theme: { ...s.theme, preset: nextColorTheme(s.theme.preset) },
        }));
      }).then(track);
      const theme = listen<string>("harbor://set-theme", (e) => {
        const id = e.payload;
        if (
          !id ||
          (!isKnownPreset(id) && !(id === "custom" && settingsRef.current.theme.customColors))
        )
          return;
        setSettings((s) => ({ ...s, theme: { ...s.theme, preset: id as typeof s.theme.preset } }));
      }).then(track);
      void Promise.all([prefs, cycle, theme])
        .then(() => {
          if (!cancelled) setTrayListenersReady(true);
        })
        .catch((error) => console.warn("[harbor] tray listeners failed", error));
    });
    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, []);

  useEffect(() => {
    if (!settingsReady || !trayPrefsReady || !trayListenersReady) return;
    const bridge = startTrayMenuBridge(() => settingsRef.current);
    trayBridgeRef.current = bridge;
    return () => {
      bridge?.dispose();
      trayBridgeRef.current = null;
    };
  }, [settingsReady, trayPrefsReady, trayListenersReady]);

  useEffect(() => {
    trayBridgeRef.current?.refresh();
  }, [settings.theme, settings.customCss, settings.uiLanguage, settings.region]);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/core").then(({ invoke }) => {
      if (cancelled) return;
      const push = () => {
        const themes = getCustomThemes().map((t) => ({ id: t.id, name: t.name }));
        void invoke("tray_set_custom_themes", { themes }).catch(() => {});
      };
      push();
      unsub = subscribeCustomThemes(push);
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  /** Changes the settings of anybody: the ones that are open, or those that are stored. */
  const change = useCallback((profileId: string, patch: Partial<Settings>): boolean => {
    const open = sourceRef.current;
    if (profileId === open.profileId || profileId === NOBODY_YET) {
      setSettings((s) => ({ ...s, ...patch }));
      return true;
    }
    const { theme } = patch;
    if (theme?.backgroundImage) void saveBgImage(theme.backgroundImage, profileId);
    // Also when they are open: the account sync reads at once what it has written, before the change
    // is drawn, and would send what stood there before.
    const stored = changeStoredSettings(profileId, patch);
    if (!open.linked || !hasSharedSettings(profileId)) return stored;
    // Who shares the settings still has a background picture of their own.
    const { backgroundImage } = settingsRef.current.theme;
    setSettings((s) => ({
      ...s,
      ...patch,
      ...(theme && { theme: { ...theme, backgroundImage } }),
    }));
    return true;
  }, []);

  // Whoever a page was drawn for made the change on it, also when somebody else is there by now.
  const [owner, setOwner] = useState(() => sourceRef.current.profileId);
  const update = useCallback(
    (patch: Partial<Settings>) => {
      if (!change(owner, patch)) return;
      // Queues the change for account sync at once. The scheduler also compares every section now
      // and then, which catches the settings written without going through here.
      const profileId = owner === NOBODY_YET ? undefined : settingsOwner(owner);
      const target = profileId ?? settingsOwner(sourceRef.current.profileId);
      noteKeyEdits(target, patch);
      notePaidEdits(target, owner, patch);
      for (const section of sectionsForPatch(patch)) markSectionDirty(section, profileId);
    },
    [change, owner],
  );

  // Same contract as the roster store: sync reads and writes through the provider for
  // the ACTIVE profile, and straight to disk for any other, because only the active
  // profile has live React state that a direct write would lose.
  useEffect(() => {
    configureLayoutStore({
      activeProfileId: () => sourceRef.current.profileId,
      readActive: () => settingsRef.current,
      write: (profileId, patch) => {
        // The ref too: sync applies several documents before React renders the first.
        if (profileId === sourceRef.current.profileId)
          settingsRef.current = { ...settingsRef.current, ...patch };
        return change(profileId, patch);
      },
    });
    return () => configureLayoutStore(null);
  }, [change]);

  useEffect(() => {
    try {
      if (localStorage.getItem("harbor.migrate.tvdbpanel.v1")) return;
      localStorage.setItem("harbor.migrate.tvdbpanel.v1", "1");
      if (!settingsRef.current.tvdbOrderPanel) {
        update({ tvdbOrderPanel: true, episodeOrderProvider: "tvdb" });
      }
    } catch {
      /* noop */
    }
  }, [update]);

  const toggleStreaming = useCallback((svc: StreamingService) => {
    setSettings((s) => ({
      ...s,
      streaming: { ...s.streaming, [svc]: !s.streaming[svc] },
    }));
    markSectionDirty("prefs.shared", settingsOwner(sourceRef.current.profileId));
  }, []);

  const switchProfile = useCallback((profileId: string, linked: boolean) => {
    const cur = sourceRef.current;
    if (cur.profileId === profileId && cur.linked === linked) {
      return;
    }
    setOwner(profileId);

    if (sourceKeyFor(cur.profileId, cur.linked) === sourceKeyFor(profileId, linked)) {
      sourceRef.current = { profileId, linked };
    } else {
      if (settingsReadyRef.current)
        persistEffective(settingsRef.current, cur.profileId, cur.linked);
      const next = loadEffective(profileId, linked);
      setUiLanguage(next.uiLanguage, next.region);
      setTmdbLanguage(next.tmdbLanguage);
      tmdbLangRef.current = effectiveTmdbLanguage();
      imgLangRef.current = next.tmdbImageLangs.join(",");
      sourceRef.current = { profileId, linked };
      if (settingsReadyRef.current) persistEffective(next, profileId, linked);
      settingsRef.current = next;
      setSettings(next);
    }

    lastSavedImageRef.current = { profileId, image: null };
    settingsRef.current = {
      ...settingsRef.current,
      theme: { ...settingsRef.current.theme, backgroundImage: null },
    };
    setSettings((s) => ({ ...s, theme: { ...s.theme, backgroundImage: null } }));

    void loadBgImage(profileId).then((img) => {
      if (sourceRef.current.profileId !== profileId) return;
      lastSavedImageRef.current = { profileId, image: img };
      settingsRef.current = {
        ...settingsRef.current,
        theme: { ...settingsRef.current.theme, backgroundImage: img },
      };
      setSettings((s) => ({ ...s, theme: { ...s.theme, backgroundImage: img } }));
    });
  }, []);

  useEffect(() => {
    const onProviderChange = (e: Event) => {
      const provider = (e as CustomEvent)?.detail?.provider as "stremio" | "nuvio" | undefined;
      if (provider) {
        setSettings((s) =>
          s.accountProvider === provider ? s : { ...s, accountProvider: provider },
        );
      }
    };
    window.addEventListener("harbor:account-provider-changed", onProviderChange);
    return () => window.removeEventListener("harbor:account-provider-changed", onProviderChange);
  }, []);

  const setSettingsLinked = useCallback(
    (linked: boolean) => {
      const cur = sourceRef.current;
      if (cur.linked === linked) return;
      if (!linked) forkToProfile(cur.profileId);
      switchProfile(cur.profileId, linked);
    },
    [switchProfile],
  );

  const hideAdult = settings.hideContent.adult !== false;
  const previousHideAdult = useRef(hideAdult);
  useLayoutEffect(() => {
    setActiveAdultFilter(hideAdult);
    if (previousHideAdult.current !== hideAdult) {
      previousHideAdult.current = hideAdult;
      window.dispatchEvent(new Event("harbor:addons-changed"));
    }
  }, [hideAdult]);

  const previousSettings = useRef(settings);
  useEffect(() => {
    if (previousSettings.current !== settings) noteNotify("context:settings");
    previousSettings.current = settings;
  }, [settings]);

  const value = useMemo(
    () => ({
      settings,
      torrentEnginePolicyPending,
      torrentEnginePolicyError,
      update,
      toggleStreaming,
      switchProfile,
      setSettingsLinked,
    }),
    [
      settings,
      torrentEnginePolicyPending,
      torrentEnginePolicyError,
      update,
      toggleStreaming,
      switchProfile,
      setSettingsLinked,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSettings() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSettings outside SettingsProvider");
  return v;
}
