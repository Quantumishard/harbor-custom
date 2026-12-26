import { ChevronLeft, Monitor, X, Loader2 } from "lucide-react";
import { PairedNavigation, pairedPage } from "./settings/paired-navigation";
import { useDevices } from "@/lib/devices/network";
import { editPreferences, type EditorState } from "@/lib/devices/editor";
import { DEFAULT } from "@/lib/settings/defaults";
import type { SettingsDevice } from "@/lib/view";
import {
  lazy,
  startTransition,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { LibraryKey } from "./settings/library-panel";
import type { RelayMode } from "./settings/relay-section";
import type { DebridKey } from "./settings/streaming-sources-panel";
import { SettingsTools } from "./settings/nav";
import { groupForSection, TOP_GROUPS } from "./settings/groups";
import { requestTracker } from "./settings/tracker-request";
import { SubTabsProvider, type SubTabReg } from "./settings/sub-tabs";
import { SettingsSidebar } from "./settings/settings-sidebar";
import { tabsFor } from "./settings/tab-registry";
import {
  applySettingsTabRequest,
  glideSettingsToTop,
  useSettingsAnchor,
  type SettingsAnchorRequest,
  type SettingsTabRequest,
} from "./settings/anchor-navigation";
import { PageActionsProvider, type PageActionReg } from "./settings/page-actions";
import { SettingsFooter } from "./settings/settings-footer";
import { SettingsActiveContext, settingsAnchor, type SectionId } from "./settings/shared";
import { ApplyPageRow } from "./settings/apply-page-row";
import { SectionCards } from "./settings/section-cards";
import { LicensesPanel } from "./settings/licenses-panel";
import { IconsPanel } from "./settings/icons-panel";
import "./settings/tv-panel/store";
import { useThemeLibraryOpen } from "./settings/theme-panel/library-open-store";
import { BackToTop } from "@/components/back-to-top";
import { resetOmdbBudget } from "@/lib/providers/omdb";
import { SettingsEditorProvider, useSettings } from "@/lib/settings";
import { useView } from "@/lib/view";
import { usePhoneShell } from "@/hooks/use-phone-shell";
import { pushBackHandler } from "@/lib/back-intercept";
import { useT } from "@/lib/i18n";
import { useMediaQuery } from "@/lib/use-media-query";
import { focusTvPageDefault } from "@/lib/keyboard-navigation";
import { isBackKey } from "@/lib/keyboard-navigation/geometry";

const IS_WEB = typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window);

const BasicsPanel = lazy(() =>
  import("./settings/basics-panel").then((m) => ({ default: m.BasicsPanel })),
);
const AccountStub = lazy(() =>
  import("./settings/account").then((m) => ({ default: m.AccountStub })),
);
const LibraryPanel = lazy(() =>
  import("./settings/library-panel").then((m) => ({ default: m.LibraryPanel })),
);
const PluginsPanel = lazy(() =>
  import("./settings/plugins-panel").then((m) => ({ default: m.PluginsPanel })),
);
const RelaySection = lazy(() =>
  import("./settings/relay-section").then((m) => ({ default: m.RelaySection })),
);
const StreamingSourcesPanel = lazy(() =>
  import("./settings/streaming-sources-panel").then((m) => ({ default: m.StreamingSourcesPanel })),
);
const StreamFiltersPanel = lazy(() =>
  import("./settings/stream-filters-panel").then((m) => ({ default: m.StreamFiltersPanel })),
);
const P2PPanel = lazy(() => import("./settings/p2p-panel").then((m) => ({ default: m.P2PPanel })));
const LanguagePanel = lazy(() =>
  import("./settings/language-panel").then((m) => ({ default: m.LanguagePanel })),
);
const SubtitlesPanel = lazy(() =>
  import("./settings/subtitles-panel").then((m) => ({ default: m.SubtitlesPanel })),
);
const QualityPanel = lazy(() =>
  import("./settings/quality-panel").then((m) => ({ default: m.QualityPanel })),
);
const MpvPanel = lazy(() => import("./settings/mpv-panel").then((m) => ({ default: m.MpvPanel })));
const AnimePanel = lazy(() =>
  import("./settings/anime-panel").then((m) => ({ default: m.AnimePanel })),
);
const ShadersPanel = lazy(() =>
  import("./settings/shaders-panel").then((m) => ({ default: m.ShadersPanel })),
);
const PlayerLayoutPanel = lazy(() =>
  import("./settings/player-layout-panel").then((m) => ({ default: m.PlayerLayoutPanel })),
);
const HotkeysPanel = lazy(() =>
  import("./settings/hotkeys-panel").then((m) => ({ default: m.HotkeysPanel })),
);
const ControllersPanel = lazy(() =>
  import("./settings/controllers-panel").then((m) => ({ default: m.ControllersPanel })),
);
const ThemePanel = lazy(() =>
  import("./settings/theme-panel").then((m) => ({ default: m.ThemePanel })),
);
const StreamBadgesPanel = lazy(() =>
  import("./settings/stream-badges-panel").then((m) => ({ default: m.StreamBadgesPanel })),
);
const AwardIconsPanel = lazy(() =>
  import("./settings/award-icons-panel").then((m) => ({ default: m.AwardIconsPanel })),
);
const WebhooksPanel = lazy(() =>
  import("./settings/webhooks-panel").then((m) => ({ default: m.WebhooksPanel })),
);
const DmNotificationsPanel = lazy(() =>
  import("./settings/dm-notifications-panel").then((m) => ({ default: m.DmNotificationsPanel })),
);
const BugReportPanel = lazy(() =>
  import("./settings/bug-report-panel").then((m) => ({ default: m.BugReportPanel })),
);
const SupportPanel = lazy(() =>
  import("./settings/support-panel").then((m) => ({ default: m.SupportPanel })),
);
const RemotesPanel = lazy(() =>
  import("./settings/remotes-panel").then((m) => ({ default: m.RemotesPanel })),
);
const TvPanel = lazy(() => import("./settings/tv-panel").then((m) => ({ default: m.TvPanel })));
const BigPicturePanel = lazy(() =>
  import("./settings/big-picture-panel").then((m) => ({ default: m.BigPicturePanel })),
);
const StoragePanel = lazy(() =>
  import("./settings/storage-panel").then((m) => ({ default: m.StoragePanel })),
);
const TrackersPanel = lazy(() =>
  import("./settings/trackers-panel").then((m) => ({ default: m.TrackersPanel })),
);
const UpdatesPanel = lazy(() =>
  import("./settings/updates-panel").then((m) => ({ default: m.UpdatesPanel })),
);
const AdvancedPanel = lazy(() =>
  import("./settings/advanced-panel").then((m) => ({ default: m.AdvancedPanel })),
);

const SECTION_PRELOAD: Partial<Record<SectionId, () => Promise<unknown>>> = {
  basics: () => import("./settings/basics-panel"),
  account: () => import("./settings/account"),
  library: () => import("./settings/library-panel"),
  plugins: () => import("./settings/plugins-panel"),
  relay: () => import("./settings/relay-section"),
  streaming: () => import("./settings/streaming-sources-panel"),
  streamFilters: () => import("./settings/stream-filters-panel"),
  p2p: () => import("./settings/p2p-panel"),
  language: () => import("./settings/language-panel"),
  subtitles: () => import("./settings/subtitles-panel"),
  player: () => import("./settings/quality-panel"),
  mpv: () => import("./settings/mpv-panel"),
  anime: () => import("./settings/anime-panel"),
  shaders: () => import("./settings/shaders-panel"),
  playerLayout: () => import("./settings/player-layout-panel"),
  hotkeys: () => import("./settings/hotkeys-panel"),
  controllers: () => import("./settings/controllers-panel"),
  theme: () => import("./settings/theme-panel"),
  badges: () => import("./settings/stream-badges-panel"),
  awardIcons: () => import("./settings/award-icons-panel"),
  webhooks: () => import("./settings/webhooks-panel"),
  dmNotifications: () => import("./settings/dm-notifications-panel"),
  bug: () => import("./settings/bug-report-panel"),
  support: () => import("./settings/support-panel"),
  licenses: () => import("./settings/licenses-panel"),
  icons: () => import("./settings/icons-panel"),
  remotes: () => import("./settings/remotes-panel"),
  tv: () => import("./settings/tv-panel"),
  bigPicture: () => import("./settings/big-picture-panel"),
  storage: () => import("./settings/storage-panel"),
  trackers: () => import("./settings/trackers-panel"),
  updates: () => import("./settings/updates-panel"),
  advanced: () => import("./settings/advanced-panel"),
};

const preloaded = new Set<SectionId>();
export function preloadSettingsSection(id: SectionId) {
  if (preloaded.has(id)) return;
  preloaded.add(id);
  void SECTION_PRELOAD[id]?.().catch(() => preloaded.delete(id));
}

const SECTION_META: Record<SectionId, { label: string; sub: string }> = {
  basics: {
    label: "Get started",
    sub: "The handful of settings most people set once. Sign in, choose how Play behaves, and pick your look.",
  },
  account: {
    label: "Account",
    sub: "Your Stremio sign-in. Library, watch progress, and addons sync from here.",
  },
  library: {
    label: "Library & metadata",
    sub: "Optional keys that unlock TMDB rails, baked-in poster ratings, fanart, and TVDB episode data.",
  },
  plugins: {
    label: "Plugins",
    sub: "Small scripts that find streams, manga and books on sites Harbor does not know about, installed from repositories you choose.",
  },
  trakt: {
    label: "Trakt",
    sub: "Connect your Trakt account to scrobble playback, sync your watchlist, and pull personalized recommendations.",
  },
  anilist: {
    label: "AniList",
    sub: "Connect your AniList account to show your anime lists as rails on the Anime page.",
  },
  mal: {
    label: "MyAnimeList",
    sub: "Connect your MyAnimeList account to sync your watch progress and browse your list.",
  },
  simkl: {
    label: "Simkl",
    sub: "Connect your Simkl account to mark what you finish as watched and sync your plan-to-watch list across apps.",
  },
  letterboxd: {
    label: "Letterboxd",
    sub: "Shows Letterboxd reviews on film pages, and your friends' reviews once you add your username.",
  },
  relay: {
    label: "Harbor Relay",
    sub: IS_WEB
      ? "Watch Together rooms are routed through Harbor's hosted relay."
      : "A Cloudflare Worker on your own account that hosts your Watch Together rooms.",
  },
  streaming: {
    label: "Streaming sources",
    sub: "How Harbor finds and resolves playable streams. Debrid keys and addon installs live here.",
  },
  streamFilters: {
    label: "Stream filters",
    sub: "Build a named filter once, then apply it in the source picker to trim a noisy stream list down to exactly what you want.",
  },
  p2p: {
    label: "P2P & servers",
    sub: "Harbor's built-in peer-to-peer engine, its self-test, and any streaming server you point it at.",
  },
  language: {
    label: "Languages",
    sub: "What language Harbor speaks, and which audio tracks it reaches for first.",
  },
  subtitles: {
    label: "Subtitles",
    sub: "Which languages, where they come from, how they sync, and how they look.",
  },
  player: {
    label: "Player & quality",
    sub: "Pick the playback engine and aspect, shape the audio, and set how episodes skip and advance.",
  },
  mpv: {
    label: "Video tuning",
    sub: "Match the picture quality to your computer, smooth out weak connections, and fine-tune the mpv engine with plain-language controls.",
  },
  anime: {
    label: "Anime tweaks",
    sub: "Smooth motion and where SVP fits in. Frame interpolation for anime lives here; picture shaders moved to their own tab.",
  },
  shaders: {
    label: "Shaders",
    sub: "GPU shaders that reshape the picture as it plays: Anime4K upscaling, HDR tone-mapping, neural upscalers, and sharpeners. Download the ones you want and Harbor applies them in the mpv engine.",
  },
  playerLayout: {
    label: "Player layout",
    sub: "Pick a theme, then rearrange every button in the player chrome. Hide what you never use, promote what you do.",
  },
  hotkeys: {
    label: "Hotkeys",
    sub: "Every shortcut Harbor responds to. Click a binding to rebind it.",
  },
  controllers: {
    label: "Controllers",
    sub: "Use a game controller to browse Harbor and control playback. Tune the sticks and see the button map.",
  },
  theme: {
    label: "Theme & appearance",
    sub: "Color presets, custom backgrounds, and the font pair Harbor renders in.",
  },
  badges: {
    label: "Stream badges",
    sub: "Remap the art for every format badge, write your own match rules, and import packs from the community.",
  },
  awardIcons: {
    label: "Award icons",
    sub: "Install icon packs or upload your own image for every award. Packs are hosted by their makers, not bundled with Harbor.",
  },
  webhooks: {
    label: "Webhooks",
    sub: "Push upcoming releases to Discord, Telegram, or your desktop. Pick which calendars feed the notifications.",
  },
  dmNotifications: {
    label: "Direct messages",
    sub: "Choose how Harbor alerts you about incoming direct messages.",
  },
  bug: {
    label: "Report a bug",
    sub: "Send a bug report straight to the Harbor team. Screenshots and screen recordings welcome.",
  },
  support: {
    label: "Support Harbor",
    sub: "Who keeps the lights on, what Harbor is built on, and where to put money if you want to.",
  },
  licenses: {
    label: "Licenses & attribution",
    sub: "Harbor's licence, the projects it is built on, and the people and services that make it possible.",
  },
  icons: {
    label: "Icons & animation",
    sub: "Every icon and animation drawn for Harbor, who drew them, and how to take one with you.",
  },
  remotes: {
    label: "Remotes",
    sub: "Harbor on your other devices: the web app, the phone remote, and the manga reader remote.",
  },
  tv: {
    label: "TV Settings",
    sub: "Set up your television from here. Everything on this page is written to your Harbor account and picked up by Big Picture on the TV, so you never have to type on a remote.",
  },
  bigPicture: {
    label: "Big Picture",
    sub: "A full screen, couch friendly Harbor for TVs, handhelds and big monitors. How it launches, the top-bar button, the interface sounds, and how it fills your screen.",
  },
  storage: {
    label: "Storage",
    sub: "See what Harbor stores on this computer and clear caches when you want the space back.",
  },
  trackers: {
    label: "Trackers",
    sub: "Services that record what you watch. Connect the ones you use and tune what each one sends.",
  },
  updates: {
    label: "Updates & backup",
    sub: "Install updates, try beta builds, and keep a copy of your setup.",
  },
  advanced: {
    label: "Advanced",
    sub: "Diagnostics, manual overrides, things most users never need.",
  },
};

const CHROME_QUERY = 'header, [data-harbor-topchrome], [class~="fixed"]';
const CHROME_GAP = 4;
const CHROME_FLOOR = 40;
const CHROME_CEIL = 200;
const CHROME_TOP_EDGE = 12;

function measureTopChrome(shell: HTMLElement): number {
  let bottom = 0;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(CHROME_QUERY))) {
    if (el === shell || shell.contains(el) || el.contains(shell)) continue;
    const cs = getComputedStyle(el);
    if (cs.position !== "fixed" || cs.visibility === "hidden" || cs.opacity === "0") continue;
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0 || rect.height > CHROME_CEIL) continue;
    if (rect.top > CHROME_TOP_EDGE) continue;
    if (rect.bottom > bottom) bottom = rect.bottom;
  }
  const ornament =
    Number.parseFloat(getComputedStyle(shell).getPropertyValue("--harbor-chrome-ornament")) || 0;
  return Math.max(CHROME_FLOOR, Math.min(CHROME_CEIL, Math.round(bottom + ornament)) + CHROME_GAP);
}

type SavedKey = LibraryKey | DebridKey;

const PairedPages = lazy(() => import("./settings/paired-pages"));

export function Settings({ visible = true }: { visible?: boolean }) {
  const {
    settingsSectionRequest: { device, nonce },
  } = useView();
  if (!device) return <SettingsScreen visible={visible} />;
  return <PairedSettings key={nonce} device={device} visible={visible} />;
}

function PairedSettings({ device, visible }: { device: SettingsDevice; visible: boolean }) {
  const { links } = useDevices();
  const peer = links.find(
    ([link, caps]) => caps.manage && device.id === link.id && device.host === link.host,
  )?.[0];
  const [retry, setRetry] = useState(0);
  const [reply, setReply] = useState<{ link: typeof peer; state: EditorState | null }>();
  useEffect(() => {
    setReply(undefined);
    if (peer && visible)
      return editPreferences(peer, DEFAULT, (state) => setReply({ link: peer, state }));
  }, [peer, visible, retry]);
  const editor = peer && reply?.link === peer ? reply.state : undefined;
  return (
    <PairedNavigation.Provider value={true}>
      <SettingsEditorProvider
        settings={editor?.settings ?? DEFAULT}
        update={editor?.update ?? (() => {})}
      >
        <SettingsScreen
          visible={visible}
          remote={{ device, offline: !peer, editor, retry: () => setRetry((v) => v + 1) }}
        />
      </SettingsEditorProvider>
    </PairedNavigation.Provider>
  );
}

type RemoteScreen = {
  device: SettingsDevice;
  offline: boolean;
  editor?: EditorState | null;
  retry: () => void;
};

function DevicePill({ remote }: { remote: RemoteScreen }) {
  const t = useT();
  const { openSettings } = useView();
  const label = t("Changing settings on {device}", {
    device: "\u2068" + remote.device.name + "\u2069",
  });
  return (
    <div className="inline-flex max-w-full min-w-0 items-center gap-2 rounded-full bg-accent/15 ps-3.5 text-sm font-semibold text-ink ring-1 ring-inset ring-accent/25">
      {remote.editor?.saving ? (
        <Loader2 aria-hidden size={16} className="shrink-0 animate-spin" />
      ) : (
        <Monitor aria-hidden size={16} className="shrink-0" />
      )}
      <span className="truncate" title={label}>
        {label}
      </span>
      {remote.offline && <span className="shrink-0 text-danger">{t("Offline")}</span>}
      <button
        type="button"
        title={t("Return to this device")}
        aria-label={t("Return to this device")}
        onClick={() => openSettings("remotes")}
        className="grid size-10 shrink-0 place-items-center rounded-full transition-colors hover:bg-ink/10 focus-visible:ring-2 focus-visible:ring-accent"
      >
        <X size={16} />
      </button>
    </div>
  );
}

function SettingsScreen({ visible, remote }: { visible: boolean; remote?: RemoteScreen }) {
  const t = useT();
  const { settings, update } = useSettings();
  const [tmdbDraft, setTmdbDraft] = useState(settings.tmdbKey);
  const [omdbDraft, setOmdbDraft] = useState(settings.omdbKey);
  const [rpdbDraft, setRpdbDraft] = useState(settings.rpdbKey);
  const [fanartDraft, setFanartDraft] = useState(settings.fanartKey);
  const [tvdbDraft, setTvdbDraft] = useState(settings.tvdbKey);
  const [rdDraft, setRdDraft] = useState(settings.rdKey);
  const [tbDraft, setTbDraft] = useState(settings.tbKey);
  const [adDraft, setAdDraft] = useState(settings.adKey);
  const [pmDraft, setPmDraft] = useState(settings.pmKey);
  const [dlDraft, setDlDraft] = useState(settings.dlKey);
  const [savedKey, setSavedKey] = useState<SavedKey | null>(null);
  const { settingsSectionRequest, topKind, goBack, chromeHidden: viewChromeHidden } = useView();
  const mobile = usePhoneShell();
  const [mobileDetail, setMobileDetail] = useState(!!settingsSectionRequest.section);
  const mobileTabs = useRef<HTMLElement>(null);
  const mobileRowRef = useRef<HTMLElement>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const TRACKER_IDS = ["trakt", "anilist", "mal", "simkl", "letterboxd"];
  const resolveSection = (id: SectionId | null | undefined): SectionId => {
    if (!id) return remote ? "mpv" : "account";
    if (TRACKER_IDS.includes(id)) {
      requestTracker(id);
      return "trackers";
    }
    return id;
  };
  const [landing, setLanding] = useState<string | null>(null);
  const [active, setActive] = useState<SectionId>(() =>
    resolveSection(settingsSectionRequest.section),
  );
  const [relayMode, setRelayMode] = useState<RelayMode>("panel");
  const [pendingAnchor, setPendingAnchor] = useState<SettingsAnchorRequest | null>(null);
  const [pendingPage, setPendingPage] = useState<{ section: SectionId; tab?: string } | null>(null);
  const [query, setQuery] = useState("");
  const narrow = useMediaQuery("(max-width: 899px)");
  const compact = narrow && !mobile;
  const [browseOpen, setBrowseOpen] = useState(false);
  const browseRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const scrollRef = useRef<HTMLElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);

  // On a cold load the top bar can receive default focus while the sidebar
  // is still suspended. Leave any control the user already reached alone.
  useEffect(() => {
    if (!visible || !settings.tvNavigation || compact || mobile) return;
    const frame = requestAnimationFrame(() => {
      const current = document.activeElement;
      if (
        current === document.body ||
        current?.matches('[data-harbor-topbar-leading] [data-tv-focused="true"]')
      ) {
        focusTvPageDefault();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, settings.tvNavigation, compact, mobile]);

  useEffect(() => {
    if (!compact) setBrowseOpen(false);
  }, [compact]);

  useEffect(() => {
    if (!compact || !browseOpen) return;
    const dismiss = (event: KeyboardEvent) => {
      if (!isBackKey(event) || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      event.stopPropagation();
      setBrowseOpen(false);
      browseRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", dismiss, true);
    return () => window.removeEventListener("keydown", dismiss, true);
  }, [compact, browseOpen]);

  const returnToIndex = () => {
    setMobileDetail(false);
    requestAnimationFrame(() =>
      (mobileRowRef.current ?? titleRef.current)?.focus({ preventScroll: true }),
    );
  };

  useEffect(() => {
    if (!mobile || !visible || !mobileDetail) return;
    return pushBackHandler(() => {
      returnToIndex();
      return true;
    });
  }, [mobile, visible, mobileDetail]);

  const closeBrowse = () => {
    if (mobile) {
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement.closest(".hset-rail")
      ) {
        mobileRowRef.current = document.activeElement;
      }
      setMobileDetail(true);
      requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
    }
    if (!compact) return;
    setBrowseOpen(false);
    requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
  };

  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!visible || !shell) return;
    // ResizeObserver delivers the initial sizes after layout and before
    // paint. A separate immediate read and rAF both forced layout on the LG,
    // including when Settings had already been covered by the next page.
    let last = -1;
    const ro = new ResizeObserver(() => {
      const next = measureTopChrome(shell);
      if (next === last) return;
      last = next;
      shell.style.setProperty("--hset-chrome-h", `${next}px`);
    });
    ro.observe(document.documentElement);
    ro.observe(shell);
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(CHROME_QUERY))) {
      if (el !== shell && !shell.contains(el)) ro.observe(el);
    }
    return () => ro.disconnect();
  }, [
    visible,
    settings.theme,
    settings.hybridTitleBar,
    settings.useNativeTitleBar,
    settings.customCss,
    topKind,
    viewChromeHidden,
  ]);

  const pendingTab = useRef<SettingsTabRequest | null>(null);
  const handleNav = (id: SectionId, anchor?: string, tab?: string) => {
    if (remote && !pairedPage(id, tab)) return;
    closeBrowse();
    setLanding(null);
    setPendingPage(null);
    // The five trackers are tabs of one panel rather than sections of their own, so a jump
    // to any of them opens Trackers on that tab instead of an id nothing renders.
    const isTracker = (TRACKER_IDS as string[]).includes(id);
    const target = isTracker ? ("trackers" as SectionId) : id;
    const wantTab = isTracker ? (tab ?? id) : tab;
    pendingTab.current = wantTab ? { section: target, tab: wantTab } : null;
    if (target === active && applySettingsTabRequest(subRegRef.current, pendingTab.current)) {
      pendingTab.current = null;
    }
    const updateDestination = () => {
      setActive(target);
      setPendingAnchor(anchor ? { anchor, tab: wantTab } : null);
    };
    // Enter the mobile detail screen and select its section in the same commit.
    if (mobile) updateDestination();
    else startTransition(updateDestination);
  };

  const selectFromRail = (id: SectionId, tab?: string) => {
    handleNav(id, undefined, tab);
  };

  const openPage = (id: SectionId, tab?: string) => {
    selectFromRail(id, tab);
    setPendingAnchor(null);
    setPendingPage({ section: id, tab });
  };

  useLayoutEffect(() => {
    const { section, tab, anchor } = settingsSectionRequest;
    if (!section) {
      if (mobile) setMobileDetail(false);
      return;
    }
    handleNav(section, anchor ? settingsAnchor(anchor) : undefined, tab);
    // A request is a one-shot navigation event, not a subscription to panel state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsSectionRequest]);

  useEffect(() => {
    if (active !== "relay") setRelayMode("panel");
  }, [active]);

  const [pageActions, setPageActions] = useState<PageActionReg>(null);
  const [subRegRaw, setSubReg] = useState<SubTabReg>(null);
  const subReg = subRegRaw?.section === active && subRegRaw.tabs.length > 0 ? subRegRaw : null;
  const subRegRef = useRef<SubTabReg>(null);
  subRegRef.current = subReg;
  useLayoutEffect(() => {
    if (mobileDetail)
      mobileTabs.current
        ?.querySelector('[aria-current="page"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [mobileDetail, subReg?.value, active]);

  useEffect(() => {
    if (!import.meta.env.DEV || !subReg) return;
    const listed = tabsFor(active).map((tab) => tab.id);
    if (listed.length === 0) return;
    const live = subReg.tabs.map((tab) => tab.id);
    const missing = live.filter((id) => !listed.includes(id));
    if (missing.length) {
      console.warn(
        `[settings] tab-registry drift on "${active}" - sidebar missing [${missing.join(", ")}]`,
      );
    }
  }, [active, subReg]);
  useLayoutEffect(() => {
    if (applySettingsTabRequest(subReg, pendingTab.current)) pendingTab.current = null;
  }, [subReg]);

  useEffect(() => {
    if (!pendingPage || active !== pendingPage.section) return;
    if (pendingPage.tab && subReg?.value !== pendingPage.tab) return;
    scrollRef.current?.scrollTo({ top: 0 });
    titleRef.current?.focus({ preventScroll: true });
    setPendingPage(null);
  }, [active, pendingPage, subReg?.value]);

  const pendingAnchorRef = useRef<SettingsAnchorRequest | null>(null);
  pendingAnchorRef.current = pendingAnchor;

  useEffect(() => {
    if (pendingAnchorRef.current) return;
    scrollRef.current?.scrollTo({ top: 0 });
  }, [active]);

  const lastSubTab = useRef<string | null>(null);
  useEffect(() => {
    const next = subReg?.value ?? null;
    const prev = lastSubTab.current;
    lastSubTab.current = next;
    if (prev === null || next === null || next === prev) return;
    if (pendingAnchorRef.current) return;
    const el = scrollRef.current;
    if (el) return glideSettingsToTop(el);
  }, [subReg?.value, pendingAnchor]);

  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current && !pendingAnchorRef.current) {
      scrollRef.current?.scrollTo({ top: 0 });
    }
    wasVisible.current = visible;
  }, [visible]);

  useSettingsAnchor(scrollRef, subRegRef, pendingAnchor, active, setPendingAnchor);

  const saveKey = (which: SavedKey, value: string) => {
    const trimmed = value.trim();
    if (which === "tmdb") update({ tmdbKey: trimmed });
    else if (which === "omdb") {
      update({ omdbKey: trimmed });
      resetOmdbBudget();
    } else if (which === "rpdb") {
      if (trimmed) update({ rpdbKey: trimmed, showImdbBadge: false, showRtBadge: false });
      else update({ rpdbKey: trimmed });
    } else if (which === "fanart") update({ fanartKey: trimmed });
    else if (which === "tvdb") update({ tvdbKey: trimmed });
    else if (which === "rd") update({ rdKey: trimmed });
    else if (which === "tb") update({ tbKey: trimmed });
    else if (which === "ad") update({ adKey: trimmed });
    else if (which === "pm") update({ pmKey: trimmed });
    else if (which === "dl") update({ dlKey: trimmed });
    setSavedKey(which);
    setTimeout(() => setSavedKey((s) => (s === which ? null : s)), 1400);
  };

  const themeLibOpen = useThemeLibraryOpen();
  const wide = active === "theme" && themeLibOpen;
  const activeGroup = groupForSection(active);
  const landingGroup = landing ? (TOP_GROUPS.find((g) => g.id === landing) ?? null) : null;
  useEffect(() => {
    if (!activeGroup) return;
    const run = () => activeGroup.children.forEach((child) => preloadSettingsSection(child));
    const ric = (window as { requestIdleCallback?: (cb: () => void) => number })
      .requestIdleCallback;
    if (ric) {
      const h = ric(run);
      return () => (window as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback?.(h);
    }
    const tid = window.setTimeout(run, 200);
    return () => window.clearTimeout(tid);
  }, [activeGroup]);

  useEffect(() => {
    if (themeLibOpen) scrollRef.current?.scrollTo({ top: 0 });
  }, [themeLibOpen]);

  const chromeHidden = wide || (active === "relay" && relayMode !== "panel");

  return (
    <SettingsActiveContext.Provider value={{ setActive: handleNav, openPage }}>
      <PageActionsProvider value={{ reg: pageActions, setReg: setPageActions }}>
        <SubTabsProvider value={{ section: active, reg: subReg, setReg: setSubReg }}>
          <div
            ref={shellRef}
            data-mobile-settings={mobile ? (mobileDetail ? "detail" : "index") : undefined}
            className="harbor-settings-shell flex h-full flex-col bg-canvas"
          >
            <div
              data-tauri-drag-region
              className="hset-top-space shrink-0"
              style={{ blockSize: "var(--hset-chrome-h, 92px)" }}
            />
            {remote && (mobile || compact) && (
              <div className="flex shrink-0 justify-center px-4 py-2">
                <DevicePill remote={remote} />
              </div>
            )}
            <div className="hset-grid" data-browse-open={compact && browseOpen ? "" : undefined}>
              <SettingsTools
                query={query}
                setQuery={(value) => {
                  setQuery(value);
                  if (compact && value.trim()) setBrowseOpen(true);
                }}
                onSubmit={handleNav}
              />
              <div className="hset-heading">
                {mobile && (
                  <button
                    type="button"
                    aria-label={t(mobileDetail ? "Back to settings" : "common.back")}
                    onClick={mobileDetail ? returnToIndex : goBack}
                    className="grid size-11 shrink-0 place-items-center rounded-full bg-elevated"
                  >
                    <ChevronLeft size={22} className="dir-icon" />
                  </button>
                )}
                <div
                  className="hset-content"
                  style={
                    remote && !mobile && !compact
                      ? { flexDirection: "row", alignItems: "center", gap: 16 }
                      : undefined
                  }
                >
                  <h1 ref={titleRef} tabIndex={-1} className="hset-title">
                    {t(
                      mobile && !mobileDetail
                        ? "Settings"
                        : (landingGroup?.label ?? SECTION_META[active].label),
                    )}
                  </h1>
                  {remote && !mobile && !compact && (
                    <div className="flex max-w-[58%] min-w-0">
                      <DevicePill remote={remote} />
                    </div>
                  )}
                </div>
                <button
                  ref={browseRef}
                  type="button"
                  className="hset-browse-toggle"
                  aria-expanded={browseOpen}
                  aria-controls="hset-page-navigation"
                  onClick={() => setBrowseOpen((open) => !open)}
                >
                  {browseOpen ? t("Close pages") : t("Browse pages")}
                </button>
              </div>
              <SettingsSidebar
                key={mobile ? settingsSectionRequest.nonce : undefined}
                mobile={mobile}
                active={active}
                activeTab={subReg?.value ?? null}
                shown={visible && (!compact || browseOpen)}
                meta={SECTION_META}
                query={query}
                onSelect={selectFromRail}
                onJump={handleNav}
              />
              {mobile && mobileDetail && subReg && (
                <nav
                  ref={mobileTabs}
                  className="mobile-settings-subtabs"
                  aria-label={t("Settings pages")}
                >
                  {subReg.tabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      aria-current={tab.id === subReg.value ? "page" : undefined}
                      onClick={() => subReg.onChange(tab.id)}
                    >
                      {t(tab.label)}
                    </button>
                  ))}
                </nav>
              )}
              <main
                ref={scrollRef}
                onTouchStart={
                  mobile && mobileDetail
                    ? (event) => {
                        const touch = event.touches[0];
                        const fromStart =
                          document.documentElement.dir === "rtl"
                            ? window.innerWidth - touch?.clientX
                            : touch?.clientX;
                        swipeStart.current =
                          event.touches.length === 1 && fromStart <= 24
                            ? { x: touch.clientX, y: touch.clientY }
                            : null;
                      }
                    : undefined
                }
                onTouchEnd={
                  mobile && mobileDetail
                    ? (event) => {
                        const start = swipeStart.current;
                        swipeStart.current = null;
                        const touch = event.changedTouches[0];
                        if (!start || !touch) return;
                        const direction = document.documentElement.dir === "rtl" ? -1 : 1;
                        if (
                          (touch.clientX - start.x) * direction > 64 &&
                          Math.abs(touch.clientY - start.y) < 45
                        )
                          returnToIndex();
                      }
                    : undefined
                }
                onTouchCancel={
                  mobile
                    ? () => {
                        swipeStart.current = null;
                      }
                    : undefined
                }
                inert={compact && browseOpen}
                className="hset-main"
                data-hset-wide={wide ? "" : undefined}
              >
                <div className="hset-content">
                  <Suspense
                    fallback={
                      <div
                        className="h-64 rounded-md bg-elevated"
                        aria-label={t("Loading settings")}
                      />
                    }
                  >
                    {remote ? (
                      remote.editor ? (
                        <PairedPages key={active} section={active} />
                      ) : (
                        <div
                          role="status"
                          className="flex items-center gap-4 rounded-2xl bg-elevated p-5 text-ink-muted"
                        >
                          {remote.offline
                            ? t("Offline")
                            : remote.editor === null
                              ? t("Connection failed")
                              : t("Loading settings")}
                          {remote.editor === null && (
                            <button
                              type="button"
                              className="rounded-xl bg-raised px-4 py-3 font-semibold text-ink"
                              onClick={remote.retry}
                            >
                              {t("common.retry")}
                            </button>
                          )}
                        </div>
                      )
                    ) : (
                      <>
                        {landingGroup && (
                          <SectionCards
                            sections={landingGroup.children}
                            meta={SECTION_META}
                            onOpen={(id) => handleNav(id)}
                          />
                        )}
                        <div
                          key={active}
                          className={`harbor-cascade flex flex-col ${landingGroup ? "hidden" : ""}`}
                        >
                          {active === "basics" && <BasicsPanel />}

                          {active === "account" && <AccountStub />}

                          {active === "library" && (
                            <LibraryPanel
                              tmdbDraft={tmdbDraft}
                              omdbDraft={omdbDraft}
                              rpdbDraft={rpdbDraft}
                              fanartDraft={fanartDraft}
                              tvdbDraft={tvdbDraft}
                              setTmdbDraft={setTmdbDraft}
                              setOmdbDraft={setOmdbDraft}
                              setRpdbDraft={setRpdbDraft}
                              setFanartDraft={setFanartDraft}
                              setTvdbDraft={setTvdbDraft}
                              savedKey={savedKey}
                              saveKey={saveKey}
                            />
                          )}

                          {active === "relay" && (
                            <RelaySection mode={relayMode} onModeChange={setRelayMode} />
                          )}

                          {active === "streaming" && (
                            <StreamingSourcesPanel
                              rdDraft={rdDraft}
                              tbDraft={tbDraft}
                              adDraft={adDraft}
                              pmDraft={pmDraft}
                              dlDraft={dlDraft}
                              setRdDraft={setRdDraft}
                              setTbDraft={setTbDraft}
                              setAdDraft={setAdDraft}
                              setPmDraft={setPmDraft}
                              setDlDraft={setDlDraft}
                              savedKey={savedKey}
                              saveKey={saveKey}
                            />
                          )}

                          {active === "streamFilters" && <StreamFiltersPanel />}

                          {active === "p2p" && <P2PPanel />}

                          {active === "plugins" && <PluginsPanel />}

                          {active === "language" && <LanguagePanel />}
                          {active === "subtitles" && <SubtitlesPanel />}

                          {active === "player" && <QualityPanel />}

                          {active === "mpv" && <MpvPanel />}

                          {active === "anime" && <AnimePanel />}

                          {active === "shaders" && <ShadersPanel />}

                          {active === "playerLayout" && <PlayerLayoutPanel />}

                          {active === "hotkeys" && <HotkeysPanel />}

                          {active === "controllers" && <ControllersPanel />}

                          {active === "theme" && <ThemePanel />}

                          {active === "badges" && <StreamBadgesPanel />}
                          {active === "awardIcons" && <AwardIconsPanel />}

                          {active === "webhooks" && <WebhooksPanel />}
                          {active === "dmNotifications" && <DmNotificationsPanel />}

                          {active === "bug" && <BugReportPanel />}
                          {active === "support" && <SupportPanel />}

                          {active === "remotes" && <RemotesPanel />}

                          {active === "tv" && <TvPanel />}

                          {active === "bigPicture" && <BigPicturePanel />}

                          {active === "storage" && <StoragePanel />}

                          {active === "trackers" && <TrackersPanel />}

                          {active === "updates" && <UpdatesPanel />}

                          {active === "advanced" && <AdvancedPanel />}

                          {active === "licenses" && <LicensesPanel />}
                          {active === "icons" && <IconsPanel />}
                        </div>
                        {!landingGroup && !chromeHidden && (
                          <ApplyPageRow section={active} title={t(SECTION_META[active].label)} />
                        )}
                      </>
                    )}
                  </Suspense>
                </div>
                {pageActions && (!remote || remote.editor) && !chromeHidden && (
                  <SettingsFooter reg={pageActions} />
                )}
              </main>
            </div>
            {(!mobile || mobileDetail) && <BackToTop scrollRef={scrollRef} />}
          </div>
        </SubTabsProvider>
      </PageActionsProvider>
    </SettingsActiveContext.Provider>
  );
}
