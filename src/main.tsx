import "./lib/random-uuid";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { StrictMode, Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { App, preloadWebOsHome } from "@/App";
import { readActiveSettingsRaw } from "@/lib/settings/profile-store";
import { BootRecovery } from "@/components/boot-recovery";
import { markBootFallback, withBootWatchdog } from "@/lib/boot-dependencies";
import { getBootSplash, setBootSplash } from "@/lib/boot-splash/handle";
import { handOffSplash } from "@/lib/boot-splash/handoff";
import { rememberHomeColors } from "@/lib/boot-splash/hints";
import { leaveWebOsSplash } from "@/lib/boot-splash/tv-dock";
import { hydrateCustomThemes } from "@/lib/custom-themes";
import { getUiLanguage } from "@/lib/i18n/store";
import { ensureUiLocale } from "@/lib/i18n/load-locale";
import { applyOsDataset, isWebOsTv } from "@/lib/platform";
import {
  keepWebOsScriptActive,
  needsWebOsScriptKeepAlive,
  waitForWebOsHome,
} from "@/lib/webos-startup";
import { sceneHomeEnabled } from "@/lib/scene/scene-page";
import { loadSecrets } from "@/lib/secret-store";
import {
  durableRecoveryNeeded,
  loadDurableStore,
  setDurableQuotaRescue,
} from "@/lib/durable-store";
import { restoreStremioSessions } from "@/lib/stremio-session";
import { forgetStremboxdSession } from "@/lib/letterboxd/forget-session";
import { getInstallFeatures, loadInstallFeatures } from "@/lib/features/install";
import { initSubtitleCache } from "@/lib/subtitles/subtitle-cache";
import { CaptionsApp } from "@/views/captions-app";
import { ModalOverlayApp } from "@/views/modal-overlay-app";
import { PipApp } from "@/views/pip";
import { VideoPipApp } from "@/views/video-pip";
import { bundledAwardsReady } from "@/lib/awards-history-eager";
import "@/lib/cw-derived-caches";
import "@/index.css";
import "@/styles/performance.css";
import "@/styles/tv.css";
import "@/styles/older-engines.css";
import "@/lib/scene/scene.css";
import "flag-icons/css/flag-icons.min.css";
import { markBrokenPictures } from "@/lib/broken-pictures";
import { endFilmOfPageBefore, LAST_FILM_MS } from "@/lib/player/page-before";
import { startTaskbarProgress } from "@/lib/download/taskbar-progress";
import { completeBetaReturnPreferences } from "@/lib/updater/beta-return";
import { durableQuotaRescue, proactiveStorageCleanup } from "@/lib/storage-recovery";
import { observeStoredHarborCursor } from "@/lib/harbor-cursor";
import {
  armStalledStartupTrace,
  observeStartupPerformance,
  preloadNativeStartupTimeline,
  probeNavigationFocusable,
  startupFinish,
  startupMark,
  startupMarkOnce,
} from "@/lib/startup-trace";

if (import.meta.env.MODE === "webos" && needsWebOsScriptKeepAlive(navigator.userAgent)) {
  const stop = keepWebOsScriptActive();
  if (import.meta.hot) import.meta.hot.dispose(stop);
}

// Loaded only when a DJ window is actually opened; not part of the core entry graph.
const DjDeckApp = lazy(() =>
  import("@/views/dj-deck-app").then((module) => ({ default: module.DjDeckApp })),
);

let returnPreferencesReady = true;

function detectRemoteMode(): boolean {
  try {
    const path = window.location.pathname.replace(/\/+$/, "") || "/";
    if (path === "/remote" || path.endsWith("/remote")) return true;
    if (path === "/reader" || path.endsWith("/reader")) return true;
    const q = new URLSearchParams(window.location.search);
    if (q.get("remote") === "1" || q.get("reader") === "1") return true;
  } catch {}
  return false;
}

function detectPipMode(): boolean {
  if (new URLSearchParams(window.location.search).get("pip") === "1") return true;
  try {
    const w = getCurrentWindow();
    if (w.label === "harbor-pip") return true;
  } catch {}
  return false;
}

/** The detached player window: chrome only, with the live mpv surface behind it. */
function detectVideoPip(): boolean {
  if (new URLSearchParams(window.location.search).get("harbor-video-pip") === "1") return true;
  try {
    const w = getCurrentWindow();
    if (w.label === "harbor-video-pip") return true;
  } catch {}
  return false;
}

function detectModalOverlay(): boolean {
  if (new URLSearchParams(window.location.search).get("harbor-modal") === "1") return true;
  try {
    const w = getCurrentWindow();
    if (w.label === "harbor-modal-overlay") return true;
  } catch {}
  return false;
}

function detectDjDeck(): boolean {
  if (new URLSearchParams(window.location.search).get("harbor-dj") === "1") return true;
  try {
    if (getCurrentWindow().label === "harbor-dj") return true;
  } catch {}
  return false;
}

function detectCaptions(): boolean {
  if (new URLSearchParams(window.location.search).get("harbor-captions") === "1") return true;
  try {
    const w = getCurrentWindow();
    if (w.label === "harbor-captions") return true;
  } catch {}
  return false;
}

const isPip = detectPipMode();
const isVideoPip = detectVideoPip();
const isModal = detectModalOverlay();
const isCaptions = detectCaptions();
const isDjDeck = detectDjDeck();
if (isDjDeck) {
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || (event.ctrlKey && event.key.toLowerCase() === "w")) {
      void import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => getCurrentWindow().close())
        .catch(() => {});
    }
  });
}
const isRemote = detectRemoteMode();
applyOsDataset();
if (isRemote) {
  document.documentElement.style.overflow = "auto";
  document.body.style.overflow = "auto";
  document.body.style.userSelect = "auto";
  document.body.style.cursor = "auto";
}
if (isModal || isVideoPip) {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
  document.body.style.backgroundColor = "transparent";
  const root = document.getElementById("root");
  if (root) {
    root.style.background = "transparent";
    root.style.backgroundColor = "transparent";
  }
}
if (import.meta.env.DEV)
  console.log(
    "[harbor] entry: pip =",
    isPip,
    "modal =",
    isModal,
    "remote =",
    isRemote,
    "label =",
    (() => {
      try {
        return getCurrentWindow().label;
      } catch {
        return "?";
      }
    })(),
  );
if (import.meta.env.DEV && !isPip && !isVideoPip && !isModal && !isRemote) {
  void import("./lib/streams/__fixtures__/verify").then((m) => m.logVerificationReport());
}
function revealRoot() {
  const root = document.getElementById("root");
  if (root instanceof HTMLElement) {
    root.removeAttribute("data-startup-hidden");
    root.inert = false;
  }
  startupMarkOnce("root.revealed");
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      startupMarkOnce("root.first-frame");
      probeNavigationFocusable();
    }),
  );
}

function dismissBootSplash() {
  const boot = document.getElementById("harbor-boot");
  if (!boot) {
    startupMarkOnce("splash.removed");
    void startupFinish();
    return;
  }
  startupMarkOnce("splash.reveal-called");
  boot.classList.add("gone");
  startupMarkOnce("splash.fade-start");
  setTimeout(() => {
    boot.remove();
    startupMarkOnce("splash.removed");
    void startupFinish();
  }, 280);
}

function StartupReady() {
  useEffect(() => {
    requestAnimationFrame(() => {
      document.getElementById("harbor-boot")?.remove();
      document.getElementById("harbor-boot-chrome")?.remove();
      revealRoot();
      startupMarkOnce("splash.removed");
    });
  }, []);
  return null;
}

/**
 * Minimum time the boot splash stays up before the app is revealed.
 *
 * The seconds after mount are the heaviest in the app's life: the home feed loads dozens of rows
 * and every background runner starts at once. Revealing during that window shows the user raw
 * loading jank; holding the splash through it means the first frame they see is a settled one.
 * This is the one constant to tune — raise it to hide more of the load, lower it to reach content
 * sooner. The launch animation can hold Home a little longer: what is left of its sail-in plays in
 * about 300 ms before Home shows (src/lib/boot-splash/), and the startup trace's
 * reveal-called→root-revealed shows by how much.
 */
const MIN_BOOT_MS = 300;

function MainRoot() {
  const [appReady, setAppReady] = useState(false);
  const markAppReady = useCallback(() => setAppReady(true), []);
  const mountedAt = useRef(performance.now());

  // Acknowledge startup and take focus as soon as the app is mounted. The window is already on
  // screen showing the splash, and holding focus back would let the user click elsewhere first.
  useEffect(() => {
    if (!appReady) return;
    startupMarkOnce("app.ready");
    if (!("__TAURI_INTERNALS__" in window)) return;
    void import("@tauri-apps/api/core").then(async ({ invoke }) => {
      await invoke("harbor_startup_ready").catch(() => {});
      if (returnPreferencesReady) {
        try {
          await invoke("handoff_confirm");
          const pending = JSON.parse(localStorage.getItem("harbor.update.pending") ?? "null");
          if (pending?.recoverable && pending.version === __APP_VERSION__) {
            localStorage.removeItem("harbor.update.pending");
          }
        } catch {
          /* Keep pending state and recovery files if startup cannot be acknowledged. */
        }
      }
    });
  }, [appReady]);

  useEffect(() => {
    startupMarkOnce("app.mounted");
  }, []);

  useEffect(() => {
    if (!appReady) return;
    const wait = Math.max(0, MIN_BOOT_MS - (performance.now() - mountedAt.current));
    let stopWaiting: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      if (isWebOsTv()) {
        revealRoot();
        stopWaiting = waitForWebOsHome(() => leaveWebOsSplash(dismissBootSplash));
        return;
      }
      // A running launch animation docks first and reveals Home itself; otherwise today's fade.
      handOffSplash({
        handle: getBootSplash(),
        rememberColors: rememberHomeColors,
        revealRoot,
        dismissBootSplash,
        markRemoved: () => startupMarkOnce("splash.removed"),
        finishTrace: () => {
          setBootSplash(null);
          void startupFinish();
        },
        mark: startupMarkOnce,
      });
    }, wait);
    return () => {
      window.clearTimeout(timer);
      stopWaiting?.();
    };
  }, [appReady]);

  return <App onReady={markAppReady} />;
}

function BootRoot({ secretsUnavailable }: { secretsUnavailable: boolean }) {
  const [recovered, setRecovered] = useState(!secretsUnavailable);
  const continueBoot = useCallback(() => setRecovered(true), []);
  const startRecovery = useCallback(() => {
    revealRoot();
    dismissBootSplash();
  }, []);
  if (recovered) return <MainRoot />;
  return <BootRecovery onContinue={continueBoot} onSplashReady={startRecovery} />;
}

/** PIP, modal, captions, DJ deck and the detached player all load this same
 *  index.html and share its localStorage. Opening one must not evict caches the main window
 *  is in the middle of using. */
const isAuxWindow = isPip || isVideoPip || isModal || isCaptions || isDjDeck;

function CompanionCursor() {
  useEffect(() => observeStoredHarborCursor(window), []);
  return null;
}

async function mount() {
  startupMark("mount.start");
  // Before the isAuxWindow branch: every window that shares this localStorage may write durable
  // keys, and each entry registers its own rescue instead of relying on an import side effect.
  setDurableQuotaRescue(durableQuotaRescue);
  markBrokenPictures(document);
  if (!isAuxWindow) {
    observeStartupPerformance();
    armStalledStartupTrace();
    void preloadNativeStartupTimeline();
  }
  // Must run before anything writes: on a full localStorage every setItem throws, and the
  // first unguarded one during the initial render kills the tree before onReady fires, so
  // the boot splash never clears. Cleaning up from inside a component is too late.
  if (!isAuxWindow) proactiveStorageCleanup();
  startupMarkOnce("boot.storage-cleanup-done");
  const featuresPromise = withBootWatchdog(
    "features",
    loadInstallFeatures().then(() => startupMarkOnce("boot.features-done")),
    2_000,
  );
  // Start the independent critical reads before waiting for features, so a
  // hung feature probe cannot serialize the rest of the boot.
  const secretsPromise = withBootWatchdog(
    "secrets",
    loadSecrets().then(() => startupMarkOnce("boot.secrets-done")),
    4_000,
  );
  const themesPromise = withBootWatchdog(
    "themes",
    hydrateCustomThemes()
      .catch(() => {})
      .then(() => startupMarkOnce("boot.themes-done")),
    1_500,
  );
  const localePromise = withBootWatchdog(
    "locale",
    ensureUiLocale(getUiLanguage()).then(() => startupMarkOnce("boot.locale-done")),
    2_000,
  );
  // Readers look the award table up synchronously, so the root waits for it like the reads above.
  // Durable keys are restored into localStorage before any reader runs; a slow or failed read keeps today's data.
  const durablePromise =
    !isAuxWindow && !isRemote
      ? withBootWatchdog("user-data", loadDurableStore(), 3_000)
      : undefined;
  // Before the app is there: it may start a film at once, which must not be the one that ends.
  const lastFilmPromise =
    !isAuxWindow && !isRemote
      ? withBootWatchdog("last-film", endFilmOfPageBefore(), LAST_FILM_MS)
      : undefined;
  const awardsPromise = withBootWatchdog(
    "awards",
    bundledAwardsReady.then(() => startupMarkOnce("boot.awards-done")),
    8_000,
  );
  // SystemJS otherwise discovers the renderer only after the first
  // catalog layout. Let it load alongside storage and award metadata.
  if (import.meta.env.HARBOR_TV && sceneHomeEnabled()) {
    void import("./views/home/scene-renderer").catch(() => {});
    // A hint only. The restored profile still decides which view mounts.
    try {
      const preferences = JSON.parse(readActiveSettingsRaw() ?? "null");
      void preloadWebOsHome(preferences?.bigPictureAutoStart !== false).catch(() => {});
    } catch {
      // A malformed setting must not block normal startup and recovery.
    }
  }
  const features = await featuresPromise;
  if (features.timedOut || features.failed) markBootFallback("features");
  const musicEnabled = getInstallFeatures().music;
  if (
    "__TAURI_INTERNALS__" in window &&
    !isModal &&
    !isCaptions &&
    !isPip &&
    !isVideoPip &&
    !isDjDeck &&
    !isRemote
  ) {
    returnPreferencesReady = completeBetaReturnPreferences(__APP_VERSION__);
    startupMarkOnce("boot.beta-return-done");
  }
  const musicStartup = musicEnabled && !isModal && !isCaptions && !isPip && !isVideoPip;
  if (musicStartup) startupMarkOnce("boot.music-start");
  const musicPromise = withBootWatchdog(
    "music",
    musicStartup
      ? import("@/lib/music/player")
          .then(({ initializeMusic }) => initializeMusic())
          .then(() => startupMarkOnce("boot.music-done"))
      : Promise.resolve(),
    3_000,
  );
  // Saved folders outside the static fs/asset scope are allowed again before any view reads them.
  const fsScopePromise =
    "__TAURI_INTERNALS__" in window && !isAuxWindow && !isRemote
      ? import("@/lib/fs-scope").then((m) => m.allowStoredFsPaths()).catch(() => {})
      : undefined;
  const [secrets, themes, locale, music, awards, , durable] = await Promise.all([
    secretsPromise,
    themesPromise,
    localePromise,
    musicPromise,
    awardsPromise,
    fsScopePromise,
    durablePromise,
    lastFilmPromise,
  ]);
  if (themes.timedOut || themes.failed) markBootFallback("themes");
  if (locale.timedOut || locale.failed) markBootFallback("locale");
  if (music.timedOut || music.failed) markBootFallback("music");
  if (awards.timedOut || awards.failed) markBootFallback("awards");
  if (durable?.timedOut || durable?.failed || durableRecoveryNeeded()) {
    markBootFallback("user-data");
  }
  const secretsUnavailable = secrets.timedOut || secrets.failed;
  if (secretsUnavailable) startupMarkOnce("boot.secrets.unavailable");
  // Needs both the restored roster and secrets.json, so it runs after their reads and before any reader.
  if (!isAuxWindow && !isRemote) restoreStremioSessions();
  forgetStremboxdSession();
  startupMarkOnce("boot.critical-done");
  // Retry queued Refract watches only from the regular app window.
  if (!isModal && !isCaptions && !isPip && !isVideoPip && !isDjDeck && !isRemote) {
    void import("@/lib/refract/sync").then(({ startRefractSync }) => startRefractSync());
  }
  if (!isModal && !isCaptions && !isDjDeck) void initSubtitleCache();
  if (!isModal && !isCaptions && !isPip && !isVideoPip && !isDjDeck) startTaskbarProgress();
  startupMarkOnce("boot.services-started");
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {isAuxWindow && <CompanionCursor />}
      {isDjDeck ? (
        musicEnabled ? (
          <Suspense fallback={null}>
            <DjDeckApp />
          </Suspense>
        ) : null
      ) : isCaptions ? (
        <CaptionsApp />
      ) : isModal ? (
        <ModalOverlayApp />
      ) : isVideoPip ? (
        <VideoPipApp />
      ) : isPip ? (
        <PipApp />
      ) : (
        <BootRoot secretsUnavailable={secretsUnavailable} />
      )}
      {(isModal || isPip || isVideoPip || isCaptions || isDjDeck) && <StartupReady />}
    </StrictMode>,
  );
  startupMarkOnce("boot.render-called");
}
void mount().catch(() => {
  console.error("[harbor] application startup failed");
});
