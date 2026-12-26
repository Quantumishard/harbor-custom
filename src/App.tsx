import { useKeepAlive } from "@/lib/use-keep-alive";
import { DeviceRoot, PairedDestination } from "@/components/device-center";
import { ProfileSyncRunner } from "@/lib/profile-sync/sync-runner";
import { startNuvioMutationRetry } from "@/lib/nuvio/nuvio-sync";
import { useNuvioSyncLoop } from "@/lib/nuvio/nuvio-sync-runtime";
import { GAMES_IN_NAV } from "@/chrome/nav-items";
import { GameAccessProvider } from "@/views/games/game-access-context";
import { GameLibraryDock } from "@/views/games/game-library-dock";
import { GameDockWelcome } from "@/views/games/game-dock-welcome";
import { loadGamesStyles } from "@/lib/games-styles";
import { HarborLoader } from "@/components/harbor-loader";
import { GameRouteLoading } from "@/views/games/game-route-loading";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { hasBackHandlers } from "@/lib/back-intercept";
import { useSportsEnabled } from "@/lib/sports/enabled";
import { usePlaylists } from "@/lib/iptv/playlists-store";
import { SportsAccessGate } from "@/views/sports/access-gate";
import { SportsEventSkeleton } from "@/views/sports/sports-skeletons";
import { SportsReminderLoop } from "@/components/sports-reminder-loop";
import {
  Component,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { lazyView as lazy, preloadableView } from "@/lib/lazy-view";
import { sceneHomeEnabled, supportsSceneTheme, SuspendScene } from "@/lib/scene/scene-page";
import { StandardHome } from "@/views/home/standard-home";
import { startIdleAway } from "@/lib/social/idle-away";
import { hasInPageBack, requestAppBack, stepBack, subscribeInPageBack } from "@/lib/app-back";
import { closeTopBackLayer, topBackLayer, watchBackLayers } from "@/lib/back-layer";
import { FloatingBack } from "@/chrome/floating-back";
import { ensureStaticHeroArt } from "@/lib/providers/anime-hero-art-static";
import { ensureCuratedLogos } from "@/lib/curated-logos";
import { ensureAwardMaster } from "@/lib/anime-awards-source";
import { WindowControls } from "@/chrome/window-controls";
import { HybridTitleBar } from "@/chrome/hybrid-title-bar";
import { WindowResizeEdges } from "@/chrome/window-resize-edges";
import { MinUIDock } from "@/chrome/minui-dock";
import { Sidebar } from "@/chrome/sidebar";
import { useSidebarRoom } from "@/chrome/sidebar/use-sidebar-room";
import { MobileDesktopNavigation } from "@/chrome/mobile-desktop-navigation";
import { DraculaSidebar } from "@/chrome/dracula-sidebar";
import { NordSidebar } from "@/chrome/nord-sidebar";
import { ForestSidebar } from "@/chrome/forest-sidebar";
import { RoyalTopbar } from "@/chrome/royal-topbar";
import { SideRail } from "@/chrome/siderail";
import { StremioRail } from "@/chrome/stremio-rail";
import { TopDock } from "@/chrome/topdock";
import { CinematicOverlay } from "@/chrome/cinematic-overlay";
import { Topbar, TogetherButton } from "@/chrome/topbar";
import { TabHotkeys } from "@/chrome/tab-hotkeys";
import { startMaintenance, subscribeMemoryPressure } from "@/lib/maintenance";
import { startupMarkOnce } from "@/lib/startup-trace";
import { MiddleClickScroll } from "@/lib/use-middle-click-scroll";
import { exitWindowFullscreenOnPlayerClose, toggleWindowFullscreen } from "@/lib/fullscreen-state";
import { playerKey, playsInHarbor } from "@/lib/player/docked-navigation";
import { useWholeWindow } from "@/lib/player/use-whole-window";
import { flushCloudSync } from "@/views/player/hooks/use-stremio-sync";
import { flushDurableStore } from "@/lib/durable-store";
import { startMarksRetry } from "@/lib/stremio-marks-retry";
import { startWriteQueueFlusher } from "@/lib/stremio-write-queue";
import {
  mediaServerConnections,
  mediaServerRefreshIntervalMs,
  mediaServerSyncDue,
  updateMediaServerConnection,
} from "@/lib/media-server/connections";
import { synchronizeMediaServer } from "@/lib/media-server/sync";
import { setNativeMemoryActive } from "@/lib/native-memory";
import { notifyTrackerStatusChanged } from "@/lib/tracker-status-events";
import { useOverlayPinned } from "@/lib/overlay-pin";
import { usePageHandover } from "@/lib/page-handover";
import {
  isAndroid,
  isAndroidTvBuild,
  isTvBuild,
  isMobilePhoneLayout,
  isRemoteRoute,
} from "@/lib/platform";
import { usePhoneShell } from "@/hooks/use-phone-shell";
import { makeSafeTauriUnlisten } from "@/lib/tauri-unlisten";
import { activeLayout, syncThemeLayout } from "@/lib/theme";
import { paintAndroidBars } from "@/lib/android-bars";
import { useThemePreview } from "@/lib/theme-preview";
import { DevErrorTrigger } from "@/components/dev-error-trigger";
import { ErrorView } from "@/components/error-view";
import { HarborErrorBoundary } from "@/components/error-boundary";
import { ContextMenu } from "@/components/context-menu";
import { WatchLocalModal } from "@/components/player/watch-local-modal";
import { LocalEpisodesModal } from "@/components/player/local-episodes-modal";
import { LocalVersionsModal } from "@/components/player/local-versions-modal";
import { CurfewGuard } from "@/components/curfew-guard";
import { HoverPreview } from "@/components/hover-preview";
import { CustomHoverCssMount } from "@/components/custom-hover-css-mount";
import { EmbedViewportRoot } from "@/components/embed-viewport";
import { InstallerViewportRoot } from "@/components/installer-viewport";
import { NewLookRoot } from "@/components/new-look-root";
import { UpdateRoot } from "@/components/update/update-root";
import { VoyageRoot } from "@/components/voyage/voyage-root";
import { ScreensaverRoot } from "@/components/screensaver/screensaver-root";
import { CustomCodeMount } from "@/components/custom-code-mount";
import { MemoryHud } from "@/components/memory-hud";
import { Profiled } from "@/components/profiled";
import { OfflineBanner } from "@/chrome/offline-banner";

const MobileShell = lazy(() =>
  import("@/views/mobile/mobile-shell").then((m) => ({ default: m.MobileShell })),
);
import { WebhookLoopMount } from "@/components/webhook-loop-mount";
import { ListToastHost } from "@/components/lists/list-toast";
import { DiagnosticsConsentHost } from "@/components/diagnostics/diagnostics-consent-host";
import { AnnouncementGlobal } from "@/components/announcement-global";
import { TogetherChatToast } from "@/components/together-chat-toast";
import { TogetherCursors } from "@/components/together-cursors";
import { TogetherHostLeavingPrompt } from "@/components/together-host-leaving-prompt";
import { TogetherInviteToast } from "@/components/together-invite-toast";
import { TogetherHostMoveGuard } from "@/components/together-host-move-guard";
import { TogetherRejoinToast } from "@/components/together-rejoin-toast";
import { TogetherSummonToast } from "@/components/together-summon-toast";
import { TogetherParticipantLeftToast } from "@/components/together-participant-left-toast";
import { AnilistSyncToast } from "@/components/anilist/anilist-sync-toast";
import { AnilistAvatarSync } from "@/components/anilist/anilist-avatar-sync";
import { MalAvatarSync } from "@/components/mal/mal-avatar-sync";
import { MalSyncToast } from "@/components/mal/mal-sync-toast";
import { MangaSyncToast } from "@/components/manga/manga-sync-toast";
import { TogetherLeaveForLiveModal } from "@/components/together-leave-for-live-modal";
import { ThemeBackdrop } from "@/components/theme-backdrop";
import { TopRankModal } from "@/components/top-rank-modal";
import { AuthProvider, useAuth } from "@/lib/auth";
import { listMangaProgress } from "@/lib/manga-progress";
import { useMusicOfWhoeverIsThere } from "@/lib/music/use-music-profile";
import { ProfilesProvider, useProfiles } from "@/lib/profiles";
import { syncProfileStats } from "@/lib/social/stats-sync";
import { useSharesWatchActivity } from "@/lib/social/watch-sharing";
import { useFeaturedListsSync } from "@/lib/social/use-featured-sync";
import { useRatingsSync } from "@/lib/social/use-ratings-sync";
import { useActivitySync } from "@/lib/social/use-activity-sync";
import { authToken, currentAuthor } from "@/lib/theme-auth";
import { startAddonListRepair } from "@/lib/account/late-addon-list";
import { startSessionRefresh } from "@/lib/account/session-refresh-runner";
import { useAutoDownloadRunner } from "@/lib/auto-download/runner";
import { RemindersRunner } from "@/lib/reminders-runner";
import { GameDownloadNotificationsRunner } from "@/lib/games/download-notifications-runner";
import { GameSourceAlertsRunner } from "@/lib/games/source-alerts-runner";
import { MangaTrackingRunner } from "@/lib/manga-tracking";
import { RemoteHostMount } from "@/lib/remote/host-mount";
import { RemoteOpenBridge } from "@/lib/remote/remote-open-bridge";
import { PlayOnModal } from "@/components/play-on-modal";
import { ControllerConnectedToast } from "@/components/controller-connected-toast";
import { GamepadRunner } from "@/components/gamepad-runner";
import { ProfileIdentitySync } from "@/lib/profile-identity-sync";
import { HarborAvatarSync } from "@/components/harbor-avatar-sync";
import { HarborNameSync } from "@/components/harbor-name-sync";
import { SettingsProfileBridge } from "@/lib/settings-profile-bridge";
import { TrackerProfileBridge } from "@/lib/tracker-profile-bridge";
import { ProfilePickerModal } from "@/components/profile-picker/picker-modal";
import { ConfirmActionModal } from "@/components/confirm-action-modal";
import { UnfinishedRestoreNotice } from "@/components/unfinished-restore-notice";
import { WatchlistSync } from "@/lib/watchlist-sync";
import { ContextMenuProvider } from "@/lib/context-menu";
import { PageContextNavigationDialogs } from "@/chrome/context-page-navigation";
import { TopRankModalProvider } from "@/lib/top-rank-modal";
import { OnboardingProvider } from "@/lib/onboarding";
import { RankingsProvider } from "@/lib/rankings";
import { SettingsProvider } from "@/lib/settings";
import { SearchProvider, useSearchActions, useSearchOpen } from "@/lib/search-context";
import { SearchOverlay } from "@/components/search/search-overlay";
import { SearchHotkey } from "@/components/search/search-hotkey";
import { LinkOutInterstitial } from "@/components/link-out-interstitial";
import { TogetherProvider, useTogether } from "@/lib/together/provider";
import { ListenTogetherProvider } from "@/lib/listen-together/provider";
import { DvrProvider } from "@/lib/dvr/provider";
import { FavoritesProvider } from "@/lib/iptv/favorites";
import { MediaFavoritesProvider } from "@/lib/media-favorites";
import { CharacterFavoritesProvider } from "@/lib/character-favorites";
import { MangaFavoritesProvider } from "@/lib/manga-favorites";
import { LocalWatchlistProvider } from "@/lib/local-watchlist";
import { useSettings } from "@/lib/settings";
import { updateBootHints } from "@/lib/boot-splash/hints";
import { mountHarborCursor } from "@/lib/harbor-cursor";
import { ensureIdentityPack, installIdentityDebug, setIdentityFlags } from "@/lib/identity";
import {
  flushPendingTorrentRemovals,
  reconcilePendingTorrentRemovals,
  reconcilePrewarmTorrents,
  torrentEngineSetOptions,
} from "@/lib/torrent/local-engine";
import { findHotkeyMatch, shouldHandleGlobalKeyboardEvent } from "@/lib/hotkeys";
import { ViewProvider, useView, type Frame, type MetaFilter, type View } from "@/lib/view";
import { requestOpenProfile, requestEditProfile } from "@/lib/social/open-profile";
import { openNotificationCenter } from "@/lib/social/notification-open";
import { anchorFromElement, openAccountMenu } from "@/lib/social/account-menu-open";
import { getUnreadCount, subscribeUnread } from "@/lib/social/unread-bridge";
import { fetchMe } from "@/lib/account/identity";
import { ThemeChromeBridge } from "@/components/theme-chrome-bridge";
import { DmLauncher } from "@/components/dm/dm-launcher";
import { UserDiscoveryHost } from "@/components/user-discovery-host";
import { ShareToDmHost } from "@/components/share-to-dm";
import { PartyInviteCenter } from "@/components/party-invite-center";
import type { MetaType } from "@/lib/cinemeta";
import { profileMediaMeta } from "@/lib/social/profile-media-meta";
import { useDiscordPresence } from "@/lib/discord/use-discord-presence";
import { useWatchShare } from "@/lib/social/watch-presence";
import { usePluginCataloguesAvailable } from "@/lib/streams/plugins/available";

// Shell re-renders on its own state (idle-evict timers, memory pressure, immersive, games nav).
// Memoizing the view stops that from cascading into a full re-render of the home feed, which the
// profiler measured rendering ~18 times a second while the user was on other tabs.
if (!isTvBuild()) void StandardHome.preload().catch(() => {});
const MemoSpooktoberHome = memo(StandardHome);
import { useInstallFeatures, useInstallFeaturesReady } from "@/lib/features/install";
import { ParentalProvider } from "@/lib/parental";
import { TraktProvider } from "@/lib/trakt/provider";
import { AnilistProvider } from "@/lib/anilist/provider";
import { MalProvider } from "@/lib/mal/provider";
import { SimklProvider } from "@/lib/simkl/provider";
import { PublicMetaDbProvider } from "@/lib/publicmetadb/provider";
import {
  useKeyboardNavigation,
  tvFocus,
  focusTvPageDefault,
  turnTvPage,
  settleFocusAfterPress,
  isVisible,
} from "@/lib/keyboard-navigation";
import { isEditable } from "@/lib/keyboard-navigation/geometry";
import { enterBigPicture, useBigPictureActive, useBigPictureReturn } from "@/lib/big-picture";
import { moveMainToMonitor } from "@/lib/monitors";
import { BpErrorBoundary } from "@/views/big-picture/bp-error-boundary";
import {
  playbackCoversBigPicture,
  shouldAutoStartBigPicture,
  shouldOfferBigPicture,
} from "@/views/big-picture/bp-logic";
import { BigPictureEntryButton } from "@/views/big-picture/bp-entry-button";
import { releaseBigPictureFullscreen } from "@/views/big-picture/use-bp-fullscreen";
import { afterFocusLayout } from "@/lib/keyboard-navigation/focus-layout";
import { getNavFocusTarget } from "@/lib/keyboard-navigation/geometry";
import { SFX } from "@/lib/sfx";
import { QueueBasket } from "@/components/queue-basket/queue-basket";

// Keep the Music UI outside the core startup graph. These chunks are not loaded
// at all when the installer reports Music as unavailable.
const SyncCopyOffer = lazy(() =>
  import("@/components/sync-copy-offer").then((m) => ({ default: m.SyncCopyOffer })),
);
const MusicDock = lazy(() =>
  import("@/components/music/music-dock").then((m) => ({ default: m.MusicDock })),
);
const MusicSurprisePrompt = lazy(() =>
  import("@/components/music/music-surprise-prompt").then((m) => ({
    default: m.MusicSurprisePrompt,
  })),
);
const MusicVideoMini = lazy(() =>
  import("@/components/music/music-video-mini").then((m) => ({ default: m.MusicVideoMini })),
);

// The webOS shell also hosts background music. Load the full dock, video
// controls and discovery prompt on entry or first playback, including tracks
// started remotely while another tab is open.
function MusicControls({ browsing }: { browsing: boolean }) {
  const [mounted, setMounted] = useState(() => !isTvBuild() || browsing);
  useEffect(() => {
    if (mounted) return;
    if (browsing) {
      setMounted(true);
      return;
    }
    let alive = true;
    let stop: (() => void) | undefined;
    void import("@/lib/music/player")
      .then(({ getMusicState, subscribeMusic }) => {
        if (!alive) return;
        const sync = () => {
          if (getMusicState().current) setMounted(true);
        };
        stop = subscribeMusic(sync);
        sync();
      })
      .catch(() => {
        if (alive) setMounted(true);
      });
    return () => {
      alive = false;
      stop?.();
    };
  }, [mounted, browsing]);
  if (!mounted && !browsing) return null;
  return (
    <Suspense fallback={null}>
      <MusicDock />
      <MusicVideoMini />
      <MusicSurprisePrompt />
    </Suspense>
  );
}

class ThemeErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode; onError?: () => void },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidCatch(err: unknown, info: ErrorInfo) {
    console.error(
      "[Harbor] Theme render failed, falling back to default chrome",
      err,
      info.componentStack,
    );
    this.props.onError?.();
  }
  render() {
    return this.state.error ? this.props.fallback : this.props.children;
  }
}

const importAnime = () => import("@/views/anime");
const importCalendar = () => import("@/views/calendar");
const importWrapped = () => import("@/views/wrapped");
const importDetail = () => import("@/views/detail");
const importAddons = () => import("@/views/addons");
const importDiscover = () => import("@/views/discover");
const importCatalogs = () => import("@/views/catalogs");
const importPlugins = () => import("@/views/plugins");
const importAward = () => import("@/views/award");
const importAnimeAward = () => import("@/views/anime-award");
const importCuratedList = () => import("@/views/curated-list");
const importFilter = () => import("@/views/filter");
const importBrands = () => import("@/views/brands");
const importGrid = () => import("@/views/grid");
const importFolderHub = () => import("@/views/folder-hub");
const importPerson = () => import("@/views/person");
const importPeople = () => import("@/views/people");
const importCollection = () => import("@/views/collection");
const importEpisodeDetail = () => import("@/views/episode-detail");
const importPlayPicker = () => import("@/views/play-picker");
const importPlayer = () => import("@/views/player");
const importMovies = () => import("@/views/movies");
const importKids = () => import("@/views/kids");
const importQueue = () => import("@/views/queue");
const importService = () => import("@/views/service");
const importSettings = () => import("@/views/settings");
const importShows = () => import("@/views/shows");
const importMusic = () => import("@/views/music");
const importGames = () => {
  const route = import("@/views/games");
  if (!import.meta.env.HARBOR_TV) return route;
  return Promise.all([route, loadGamesStyles()]).then(([module]) => module);
};
const importLibrary = () => import("@/views/library");
const importCommunityCollections = () => import("@/views/collections/community-hub");
const importSports = () => import("@/views/sports");
const importLive = () => import("@/views/live");
const importMatchDetail = () => import("@/views/live/match-detail-view");
const importVod = () => import("@/views/playlist-vod");
const DevicesView = lazy(() => import("@/views/devices"));
const importDownloads = () => import("@/views/downloads");
const importOnboarding = () => import("@/components/onboarding");

const AnimeView = preloadableView<
  Parameters<Awaited<ReturnType<typeof importAnime>>["AnimeView"]>[0]
>(() => importAnime().then((m) => m.AnimeView));
const CalendarView = preloadableView<
  Parameters<Awaited<ReturnType<typeof importCalendar>>["CalendarView"]>[0]
>(() => importCalendar().then((m) => m.CalendarView));
const WrappedView = lazy(() => importWrapped().then((m) => ({ default: m.WrappedView })));
const DetailView = preloadableView<
  Parameters<Awaited<ReturnType<typeof importDetail>>["DetailView"]>[0]
>(() => importDetail().then((m) => m.DetailView));
const AddonsView = preloadableView<
  Parameters<Awaited<ReturnType<typeof importAddons>>["AddonsView"]>[0]
>(() => importAddons().then((m) => m.AddonsView));
const PreloadedDiscover = preloadableView<
  Parameters<Awaited<ReturnType<typeof importDiscover>>["Discover"]>[0]
>(() => importDiscover().then((m) => m.Discover));
const Discover = memo(PreloadedDiscover);
const PreloadedCatalogs = preloadableView<
  Parameters<Awaited<ReturnType<typeof importCatalogs>>["Catalogs"]>[0]
>(() => importCatalogs().then((m) => m.Catalogs));
const Catalogs = memo(PreloadedCatalogs);
const PluginsView = lazy(() => importPlugins().then((m) => ({ default: m.Plugins })));
const AwardView = lazy(() => importAward().then((m) => ({ default: m.AwardView })));
const AnimeAwardView = lazy(() => importAnimeAward().then((m) => ({ default: m.AnimeAwardView })));
const CuratedListView = lazy(() =>
  importCuratedList().then((m) => ({ default: m.CuratedListView })),
);
const FilterView = lazy(() => importFilter().then((m) => ({ default: m.FilterView })));
const BrandsView = lazy(() => importBrands().then((m) => ({ default: m.BrandsView })));
const GridView = lazy(() => importGrid().then((m) => ({ default: m.GridView })));
const FolderHubView = lazy(() => importFolderHub().then((m) => ({ default: m.FolderHubView })));
const PersonView = lazy(() => importPerson().then((m) => ({ default: m.PersonView })));
const PeopleView = lazy(() => importPeople().then((m) => ({ default: m.PeopleView })));
const ProfileView = lazy(() =>
  import("@/views/profile/profile").then((m) => ({ default: m.ProfileView })),
);
const SharedListView = lazy(() =>
  import("@/views/shared-list").then((m) => ({ default: m.SharedListView })),
);
const FeedView = lazy(() => import("@/views/feed").then((m) => ({ default: m.FeedView })));
const GroupsView = lazy(() => import("@/views/groups").then((m) => ({ default: m.GroupsView })));
const GroupView = lazy(() => import("@/views/group").then((m) => ({ default: m.GroupView })));
const CollectionView = lazy(() => importCollection().then((m) => ({ default: m.CollectionView })));
const AddonCollectionView = lazy(() =>
  import("@/views/addon-collection").then((m) => ({ default: m.AddonCollectionView })),
);
const EpisodeDetailView = lazy(() =>
  importEpisodeDetail().then((m) => ({ default: m.EpisodeDetailView })),
);
const CollectionsView = lazy(() =>
  import("@/views/collections").then((m) => ({ default: m.CollectionsView })),
);
const CommunityCollectionsView = preloadableView<
  Parameters<Awaited<ReturnType<typeof importCommunityCollections>>["CommunityCollectionsView"]>[0]
>(() => importCommunityCollections().then((m) => m.CommunityCollectionsView));
const PlayPicker = lazy(() => importPlayPicker().then((m) => ({ default: m.PlayPicker })));
// Evicting a parked page updates the shell while the player is still running.
const PlayerView = memo(lazy(() => importPlayer().then((m) => ({ default: m.PlayerView }))));
const PreloadedMovies = preloadableView<
  Parameters<Awaited<ReturnType<typeof importMovies>>["Movies"]>[0]
>(() => importMovies().then((m) => m.Movies));
const Movies = memo(PreloadedMovies);
const Kids = preloadableView<Parameters<Awaited<ReturnType<typeof importKids>>["Kids"]>[0]>(() =>
  importKids().then((m) => m.Kids),
);
const KidsDetailView = lazy(() =>
  import("@/views/kids-detail").then((m) => ({ default: m.KidsDetailView })),
);
const QueueView = lazy(() => importQueue().then((m) => ({ default: m.QueueView })));
const ServiceView = lazy(() => importService().then((m) => ({ default: m.ServiceView })));
const Settings = preloadableView<
  Parameters<Awaited<ReturnType<typeof importSettings>>["Settings"]>[0]
>(() => importSettings().then((m) => m.Settings));
const Shows = preloadableView<Parameters<Awaited<ReturnType<typeof importShows>>["Shows"]>[0]>(() =>
  importShows().then((m) => m.Shows),
);
const LibraryView = preloadableView<
  Parameters<Awaited<ReturnType<typeof importLibrary>>["LibraryView"]>[0]
>(() => importLibrary().then((m) => m.LibraryView));
const MusicView = preloadableView<
  Parameters<Awaited<ReturnType<typeof importMusic>>["MusicView"]>[0]
>(() => importMusic().then((m) => m.MusicView));
const GamesView = lazy(() => importGames().then((m) => ({ default: m.GamesView })));
const LiveView = preloadableView<Parameters<Awaited<ReturnType<typeof importLive>>["LiveView"]>[0]>(
  () => importLive().then((m) => m.LiveView),
);
const MatchDetailView = lazy(() =>
  importMatchDetail().then((m) => ({ default: m.MatchDetailView })),
);
const PlaylistVodView = lazy(() => importVod().then((m) => ({ default: m.PlaylistVodView })));
const SportsView = lazy(() => importSports().then((m) => ({ default: m.SportsView })));
const DownloadsView = preloadableView<
  Parameters<Awaited<ReturnType<typeof importDownloads>>["DownloadsView"]>[0]
>(() => importDownloads().then((m) => m.DownloadsView));
const MangaView = preloadableView<object>(() => import("@/views/manga").then((m) => m.MangaView));
const EBookView = preloadableView<object>(() => import("@/views/ebook").then((m) => m.EBookView));
const mobileViewPreloaders: Partial<Record<View, () => Promise<unknown>>> = {
  addons: AddonsView.preload,
  anime: AnimeView.preload,
  calendar: CalendarView.preload,
  catalogs: PreloadedCatalogs.preload,
  "collections-hub": CommunityCollectionsView.preload,
  discover: PreloadedDiscover.preload,
  downloads: DownloadsView.preload,
  ebook: EBookView.preload,
  kids: Kids.preload,
  library: LibraryView.preload,
  live: LiveView.preload,
  manga: MangaView.preload,
  movies: PreloadedMovies.preload,
  music: MusicView.preload,
  settings: Settings.preload,
  shows: Shows.preload,
};

function preloadMobileView(view: View) {
  return mobileViewPreloaders[view]?.();
}

const OnboardingModal = lazy(() =>
  importOnboarding().then((m) => ({ default: m.OnboardingModal })),
);

const BigPictureShell = preloadableView<object>(() =>
  import("@/views/big-picture/bp-shell").then((m) => m.BigPictureShell),
);

export function preloadWebOsHome(bigPicture: boolean) {
  if (!bigPicture) return StandardHome.preload();
  void import("@/views/big-picture/bp-home-cache")
    .then(({ warmBpHomeCache }) => warmBpHomeCache())
    .catch(() => {});
  return BigPictureShell.preload();
}
const importMidnightShell = () => import("@/themes/midnight/MidnightShell");
let MidnightShellLazy = lazy(importMidnightShell);

function useViewPreloader(tmdbKey: string, suspended = false) {
  const keyRef = useRef(tmdbKey);
  keyRef.current = tmdbKey;
  useEffect(() => {
    if (suspended || typeof window === "undefined") return;
    let cancelled = false;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    let handle = 0;
    const idle = typeof win.requestIdleCallback === "function";
    const schedule = (cb: () => void) => {
      handle = idle ? win.requestIdleCallback!(cb, { timeout: 2500 }) : window.setTimeout(cb, 1200);
    };
    // Keep the webOS working set small while warming the routes reached
    // directly from the shelves. Never fetch catalogs in the background here.
    const preloaders: Array<() => Promise<unknown>> = isTvBuild()
      ? [DetailView.preload, AnimeView.preload, PreloadedMovies.preload, Shows.preload]
      : [
          DetailView.preload,
          PreloadedDiscover.preload,
          PreloadedMovies.preload,
          Shows.preload,
          AnimeView.preload,
          PreloadedCatalogs.preload,
          importPlayPicker,
          importPlayer,
          Settings.preload,
          AddonsView.preload,
          importPerson,
          importPeople,
          importFilter,
          CalendarView.preload,
          LiveView.preload,
          importQueue,
          importAward,
          importAnimeAward,
          importService,
          importOnboarding,
          importPlugins,
          LibraryView.preload,
          CommunityCollectionsView.preload,
          DownloadsView.preload,
          importGrid,
          importWrapped,
          Kids.preload,
          async () => {
            if (keyRef.current) {
              const m = await import("@/lib/feed/pool");
              if (!cancelled) await m.getPool(keyRef.current);
            }
          },
        ];
    let next = 0;
    const warmNext = () => {
      if (cancelled || next >= preloaders.length) return;
      // One module per idle opportunity: warming every view at once evaluates
      // unrelated feature modules and starts their storage/network work during Home boot.
      void preloaders[next++]()
        .catch(() => {})
        .finally(() => {
          if (!cancelled) schedule(warmNext);
        });
    };
    schedule(warmNext);
    return () => {
      cancelled = true;
      if (idle) win.cancelIdleCallback?.(handle);
      else window.clearTimeout(handle);
    };
  }, [suspended]);
}

// Allow a short return from a child page before unmounting its parent view.
function useRetainedValue<T>(value: T | null): T | null {
  const retained = useRef<T | null>(value);
  if (value !== null) retained.current = value;
  return retained.current;
}

const IDLE_EVICT_MS = 30 * 60 * 1000;
const PRESSURE_EVICT_MS = 1500;
// Back leads to these pages, so rebuilding one is something the viewer waits for.
const STACKED_EVICT_MS = 5 * 60 * 1000;
const UI_SCALE_MIN = 0.8;
const UI_SCALE_MAX = 1.6;
const UI_SCALE_STEP = 0.05;
const UI_SCALE_ACTIVITY_EVENT = "harbor:ui-scale-activity";

function clampUiScale(scale: number): number {
  return Math.max(UI_SCALE_MIN, Math.min(UI_SCALE_MAX, Math.round(scale * 100) / 100));
}

/**
 * Renders children after the shell's first paint. Every background runner fires its first IPC
 * round at mount; doing that inside the home feed's first commit put a ~630ms React work loop in
 * the boot frame. Two frames of delay lets the shell paint before that work lands.
 */
function AfterFirstPaint({ children, delayMs = 0 }: { children: ReactNode; delayMs?: number }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let second = 0;
    let timer = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (delayMs > 0) timer = window.setTimeout(() => setReady(true), delayMs);
        else setReady(true);
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      window.clearTimeout(timer);
    };
  }, [delayMs]);
  return ready ? <>{children}</> : null;
}

function useIdleEvict(active: boolean, pin = false, keepInactive = true, stacked = false): boolean {
  const visible = active || pin;
  const [alive, setAlive] = useState(visible);
  const retained = visible || (keepInactive && alive);
  // Synchronize during this render. A passive state update here commits
  // the whole shell a second time just as the new catalog starts painting.
  if (alive !== retained) setAlive(retained);

  useEffect(() => {
    if (!retained || visible) return;
    // Only parked screens need an eviction clock. The subscription
    // immediately reports the current memory pressure.
    let timer: ReturnType<typeof setTimeout>;
    const unsubscribe = subscribeMemoryPressure((pressure) => {
      clearTimeout(timer);
      const idle = stacked ? STACKED_EVICT_MS : IDLE_EVICT_MS;
      timer = setTimeout(() => setAlive(false), pressure ? PRESSURE_EVICT_MS : idle);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [retained, visible, stacked]);
  return retained;
}

// Keeping eviction state local avoids repeating the shell render on every
// catalog switch. A parked catalog can also expire without waking its siblings.
function CatalogLifetime({
  active,
  keepInactive,
  stacked = false,
  children,
}: {
  active: boolean;
  keepInactive: boolean;
  /** The page is below the current one, so Back returns to it. */
  stacked?: boolean;
  children: ReactNode;
}) {
  return useIdleEvict(active, false, keepInactive, stacked) ? children : null;
}

function HarborMouseCursor() {
  const { settings } = useSettings();
  const cursor = useRef<ReturnType<typeof mountHarborCursor> | null>(null);
  useLayoutEffect(() => {
    if (!settings.harborCursor) return;
    const session = mountHarborCursor(window);
    cursor.current = session;
    return () => {
      session.dispose();
      cursor.current = null;
    };
  }, [settings.harborCursor]);
  useLayoutEffect(() => {
    if (settings.harborCursor) cursor.current?.setScale(settings.harborCursorScale);
  }, [settings.harborCursor, settings.harborCursorScale]);
  return null;
}

export function App({ onReady }: { onReady?: () => void }) {
  useEffect(() => {
    if (isRemoteRoute() || !("__TAURI_INTERNALS__" in window)) return;
    void import("@/lib/manga/upscale/queue")
      .then(({ startChapterUpscaleQueue }) => startChapterUpscaleQueue())
      .catch((error) => console.warn("[manga-upscale] queue startup failed", error));
  }, []);
  return (
    <SettingsProvider syncTorrentEnginePolicy>
      {!isRemoteRoute() && <HarborMouseCursor />}
      <ProfilesProvider>
        <ParentalProvider>
          <TraktProvider>
            <AnilistProvider>
              <MalProvider>
                <SimklProvider>
                  <PublicMetaDbProvider>
                    <RankingsProvider>
                      <AuthProvider>
                        <OnboardingProvider>
                          <TogetherProvider>
                            <ViewProvider>
                              <ListenTogetherProvider>
                                <SearchProvider>
                                  <DvrProvider>
                                    <FavoritesProvider>
                                      <MediaFavoritesProvider>
                                        <CharacterFavoritesProvider>
                                          <MangaFavoritesProvider>
                                            <LocalWatchlistProvider>
                                              <ContextMenuProvider>
                                                <TopRankModalProvider>
                                                  <HarborErrorBoundary>
                                                    <ProfileIdentitySync />
                                                    <HarborAvatarSync />
                                                    <HarborNameSync />
                                                    <SettingsProfileBridge />
                                                    <TrackerProfileBridge />
                                                    <AnilistAvatarSync />
                                                    <MalAvatarSync />
                                                    <MiddleClickScroll />
                                                    <ThemeBackdrop />
                                                    <Profiled id="startup.watchlist-sync">
                                                      <WatchlistSync />
                                                    </Profiled>
                                                    {isRemoteRoute() ? (
                                                      <>
                                                        <Suspense fallback={null}>
                                                          <MobileShell />
                                                        </Suspense>
                                                        <RevealOnMount onReady={onReady} />
                                                      </>
                                                    ) : (
                                                      <Profiled id="shell">
                                                        <Shell onReady={onReady} />
                                                      </Profiled>
                                                    )}
                                                    {!isRemoteRoute() && !isTvBuild() && (
                                                      <Suspense fallback={null}>
                                                        <OnboardingModal />
                                                      </Suspense>
                                                    )}
                                                    <TogetherInviteToast />
                                                    <TogetherHostMoveGuard />
                                                    <TogetherRejoinToast />
                                                    <TogetherFloater />
                                                    <TogetherHostLeavingPrompt />
                                                    <TogetherSummonToast />
                                                    <TogetherParticipantLeftToast />
                                                    <AnilistSyncToast />
                                                    <MalSyncToast />
                                                    <MangaSyncToast tracker="anilist" />
                                                    <MangaSyncToast tracker="mal" />
                                                    <ListToastHost />
                                                    <DiagnosticsConsentHost />
                                                    <TogetherLeaveForLiveModal />
                                                    <AfterFirstPaint>
                                                      <TogetherLocationPublisher />
                                                      <IdleAwayRunner />
                                                      <SessionRefreshRunner />
                                                      <AddonListRepairRunner />
                                                      <NuvioSyncLoopRunner />
                                                      <DeviceRoot />
                                                      <RemoteHostMount />
                                                      <RemoteOpenBridge />
                                                    </AfterFirstPaint>
                                                    <AfterFirstPaint delayMs={1500}>
                                                      <StatsSyncRunner />
                                                      <FeaturedListsSyncRunner />
                                                      <RatingsSyncRunner />
                                                      {!isRemoteRoute() && (
                                                        <>
                                                          <ProfileSyncRunner />
                                                          <Suspense fallback={null}>
                                                            <SyncCopyOffer />
                                                          </Suspense>
                                                        </>
                                                      )}
                                                      <ActivitySyncRunner />
                                                    </AfterFirstPaint>
                                                    <AfterFirstPaint>
                                                      <MediaServerSyncRunner />
                                                      <IdentityStartupRunner />
                                                      <NuvioMutationRetryRunner />
                                                      <AutoDownloadRunner />
                                                      <RemindersRunner />
                                                      <GameDownloadNotificationsRunner />
                                                      <GameSourceAlertsRunner />
                                                      <MangaTrackingRunner />
                                                    </AfterFirstPaint>
                                                    <PlayOnModal />
                                                    <GamepadRunner />
                                                    <ControllerConnectedToast />
                                                    <AfterFirstPaint>
                                                      <DiscordPresence />
                                                      <WatchPresenceRunner />
                                                    </AfterFirstPaint>
                                                    <Profiled id="startup.context-menu">
                                                      <ContextMenu />
                                                    </Profiled>
                                                    <PageContextNavigationDialogs />
                                                    <AnnouncementGlobal />
                                                    <WatchLocalModal />
                                                    <LocalEpisodesModal />
                                                    <LocalVersionsModal />
                                                    <HoverPreview />
                                                    <CustomHoverCssMount />
                                                    <TopRankModal />
                                                    <ProfilePickerModal />
                                                    <ConfirmActionModal />
                                                    <UnfinishedRestoreNotice />
                                                    <CurfewGuard />
                                                    <Profiled id="search.overlay">
                                                      <SearchOverlay />
                                                    </Profiled>
                                                    <SearchHotkey />
                                                    <LinkOutInterstitial />
                                                    <EmbedViewportRoot />
                                                    <InstallerViewportRoot />
                                                    <UpdateRoot />
                                                    <NewLookRoot />
                                                    <VoyageRoot />
                                                    <ScreensaverRoot />
                                                  </HarborErrorBoundary>
                                                  <ErrorView />
                                                  <DevErrorTrigger />
                                                </TopRankModalProvider>
                                              </ContextMenuProvider>
                                            </LocalWatchlistProvider>
                                          </MangaFavoritesProvider>
                                        </CharacterFavoritesProvider>
                                      </MediaFavoritesProvider>
                                    </FavoritesProvider>
                                  </DvrProvider>
                                </SearchProvider>
                              </ListenTogetherProvider>
                            </ViewProvider>
                          </TogetherProvider>
                        </OnboardingProvider>
                      </AuthProvider>
                    </RankingsProvider>
                  </PublicMetaDbProvider>
                </SimklProvider>
              </MalProvider>
            </AnilistProvider>
          </TraktProvider>
        </ParentalProvider>
      </ProfilesProvider>
    </SettingsProvider>
  );
}

function TogetherFloater() {
  const { chromeHidden } = useView();
  if (chromeHidden) return null;
  return (
    <>
      <TogetherChatToast />
      <TogetherCursors />
    </>
  );
}

function AutoDownloadRunner() {
  useAutoDownloadRunner();
  return null;
}

function FeaturedListsSyncRunner() {
  useFeaturedListsSync();
  return null;
}

function RatingsSyncRunner() {
  useRatingsSync();
  return null;
}

function ActivitySyncRunner() {
  useActivitySync();
  return null;
}

const IDENTITY_SYNC_FIRST_MS = 4000;
const IDENTITY_SYNC_EVERY_MS = 6 * 60 * 60 * 1000;

function IdentityStartupRunner() {
  const { settings } = useSettings();
  const enabled = settings.animeIdentityEnabled;
  useEffect(() => {
    setIdentityFlags({ pack: enabled, cards: enabled });
    if (import.meta.env.DEV) installIdentityDebug();
    if (!enabled) return;
    const run = () => {
      void ensureIdentityPack(false).catch(() => {});
    };
    const first = window.setTimeout(run, IDENTITY_SYNC_FIRST_MS);
    const every = window.setInterval(run, IDENTITY_SYNC_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [enabled]);
  return null;
}

const MEDIA_SERVER_SYNC_MS = 15 * 60 * 1000;

function MediaServerSyncRunner() {
  useEffect(() => {
    let cancelled = false;
    let running = false;
    const launchSynced = new Set<string>();
    const refresh = async () => {
      if (running) return;
      running = true;
      try {
        for (const connection of mediaServerConnections().filter(
          (entry) =>
            mediaServerSyncDue(entry) &&
            (entry.refreshInterval !== "launch" || !launchSynced.has(entry.id)),
        )) {
          if (cancelled) break;
          if (connection.refreshInterval === "launch") launchSynced.add(connection.id);
          await synchronizeMediaServer(connection).catch((cause) => {
            const at = Date.now();
            updateMediaServerConnection(
              connection.id,
              {
                lastSyncResult: {
                  ok: false,
                  message: cause instanceof Error ? cause.message : String(cause),
                  at,
                },
              },
              connection.profileId,
            );
          });
        }
      } finally {
        running = false;
      }
    };
    const onWake = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    // Wake when the soonest configured interval is due (or the base cadence),
    // so custom minute-level intervals are honored instead of a fixed 15-minute poll.
    let timer: number | undefined;
    const nextDelay = () => {
      const now = Date.now();
      let soonest = MEDIA_SERVER_SYNC_MS;
      for (const entry of mediaServerConnections()) {
        const interval = mediaServerRefreshIntervalMs(entry);
        if (interval == null) continue;
        const due = entry.lastSyncAt == null ? 0 : entry.lastSyncAt + interval - now;
        soonest = Math.min(soonest, Math.max(0, due));
      }
      return Math.min(MEDIA_SERVER_SYNC_MS, Math.max(30_000, soonest));
    };
    const schedule = () => {
      if (cancelled) return;
      timer = window.setTimeout(() => void refresh().finally(schedule), nextDelay());
    };
    const initial = window.setTimeout(() => void refresh().finally(schedule), 2500);
    const onProfile = () => {
      launchSynced.clear();
      void refresh();
    };
    window.addEventListener("harbor:active-profile-changed", onProfile);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      window.clearTimeout(initial);
      window.removeEventListener("harbor:active-profile-changed", onProfile);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, []);
  return null;
}

function SessionRefreshRunner() {
  useEffect(startSessionRefresh, []);
  return null;
}

function AddonListRepairRunner() {
  useEffect(startAddonListRepair, []);
  return null;
}

function NuvioSyncLoopRunner() {
  const { player } = useView();
  useNuvioSyncLoop(!player);
  return null;
}

function IdleAwayRunner() {
  useEffect(() => startIdleAway(), []);
  return null;
}

const STATS_SYNC_FIRST_MS = 4000;
const STATS_SYNC_EVERY_MS = 600000;
const STATS_SYNC_MIN_GAP_MS = 120000;

function StatsSyncRunner() {
  const { authKey } = useAuth();
  const { activeId } = useProfiles();
  const sharing = useSharesWatchActivity();
  useEffect(() => {
    if (!authToken() || !sharing) return;
    const pid = activeId ?? "default";
    let last = 0;
    let alive = true;
    const run = (force: boolean) => {
      if (!alive || !authToken()) return;
      const now = performance.now();
      if (!force && now - last < STATS_SYNC_MIN_GAP_MS) return;
      last = now;
      syncProfileStats(authKey, listMangaProgress(pid).length).catch(() => {});
    };
    const first = window.setTimeout(() => run(true), STATS_SYNC_FIRST_MS);
    const every = window.setInterval(() => run(false), STATS_SYNC_EVERY_MS);
    const onFocus = () => run(false);
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.clearTimeout(first);
      window.clearInterval(every);
      window.removeEventListener("focus", onFocus);
    };
  }, [authKey, activeId, sharing]);
  return null;
}

function TogetherLocationPublisher() {
  const { topKind, meta, personId, picker, player, service, addonDetailId } = useView();
  const { snapshot, sendPresence } = useTogether();
  const inSession = snapshot.state === "joined";
  const participantsCount = snapshot.participants.length;
  useEffect(() => {
    if (!inSession) return;
    const location = computeLocation();
    sendPresence(location ?? undefined);
    const id = window.setInterval(() => sendPresence(location ?? undefined), 6000);
    return () => window.clearInterval(id);
    function computeLocation(): import("@/lib/together/protocol").ParticipantLocation | null {
      const metaToLoc = (m: import("@/lib/cinemeta").Meta) => ({
        id: m.id,
        type: (m.type === "series" ? "series" : "movie") as "movie" | "series",
        name: m.name,
        poster: m.poster,
        background: m.background,
        releaseInfo: m.releaseInfo,
        logo: m.logo,
      });
      if (player) {
        return {
          kind: "player" as const,
          meta: metaToLoc(player.meta),
          episode: player.episode
            ? {
                season: player.episode.season,
                episode: player.episode.episode,
                name: player.episode.name,
              }
            : undefined,
        };
      }
      if (picker) {
        return {
          kind: "picker" as const,
          meta: metaToLoc(picker.meta),
          episode: picker.episode
            ? {
                season: picker.episode.season,
                episode: picker.episode.episode,
                name: picker.episode.name,
              }
            : undefined,
        };
      }
      if (topKind === "meta" && meta) return { kind: "meta" as const, meta: metaToLoc(meta) };
      if (topKind === "person" && personId != null) return { kind: "person" as const, personId };
      if (topKind === "service" && service) return { kind: "service" as const, service };
      if (topKind === "addon-detail" && addonDetailId)
        return { kind: "addon-detail" as const, addonId: addonDetailId };
      if (topKind === "home") return { kind: "home" };
      if (topKind === "discover") return { kind: "discover" };
      if (topKind === "anime") return { kind: "anime" };
      if (topKind === "queue") return { kind: "queue" };
      if (topKind === "addons") return { kind: "addons" };
      if (topKind === "library") return { kind: "home" };
      if (topKind === "settings") return { kind: "settings" };
      return null;
    }
  }, [
    inSession,
    sendPresence,
    topKind,
    meta?.id,
    personId,
    picker?.meta.id,
    picker?.episode?.season,
    picker?.episode?.episode,
    player?.meta.id,
    player?.episode?.season,
    player?.episode?.episode,
    service,
    addonDetailId,
    participantsCount,
  ]);
  return null;
}

function DiscordPresence() {
  useDiscordPresence();
  return null;
}

function WatchPresenceRunner() {
  useWatchShare();
  return null;
}

function filterReactKey(f: MetaFilter): string {
  if (f.kind === "year" || f.kind === "runtime")
    return `filter-${f.kind}-${f.mediaType}-${f.value}`;
  if (f.kind === "country" || f.kind === "language")
    return `filter-${f.kind}-${f.mediaType}-${f.iso}`;
  return `filter-${f.kind}-${f.mediaType}-${f.id}`;
}

function parseDeepLinkEpisode(videoId?: string): { season: number; episode: number } | undefined {
  if (!videoId) return undefined;
  const parts = videoId.split(":");
  if (parts.length < 3) return undefined;
  const season = Number(parts[parts.length - 2]);
  const episode = Number(parts[parts.length - 1]);
  if (!Number.isFinite(season) || !Number.isFinite(episode)) return undefined;
  return { season, episode };
}

function RevealOnMount({ onReady }: { onReady?: () => void }) {
  useEffect(() => {
    startupMarkOnce("shell.committed");
    onReady?.();
  }, [onReady]);
  return null;
}

function Shell({ onReady }: { onReady?: () => void }) {
  const {
    topKind,
    service,
    meta,
    metaLiveContext,
    metaEpisodeHint,
    episodeDetail,
    personId,
    profileHandle,
    feedOpen,
    groupsOpen,
    groupId,
    listHandle,
    listId,
    openList,
    collectionId,
    addonCollectionMeta,
    filter,
    brands,
    grid,
    folderHub,
    awardType,
    animeAwardSource,
    curatedListId,
    picker,
    player,
    setView,
    openSettings,
    navDepth,
    canGoBack,
    goBack,
    canGoForward,
    goForward,
    openMeta,
    openManga,
    openEBook,
    openPerson,
    peopleInit,
    openPlayer,
    openGames,
    openSportsEvent,
    stackKinds,
    chromeHidden,
    exitPickerToDetail,
  } = useView();
  const { settings, update } = useSettings();
  const searchOpen = useSearchOpen();
  const { setOpen: setSearchOpen } = useSearchActions();
  const bigPicture = useBigPictureActive();
  useBigPictureReturn(topKind);
  const bigPictureBootChecked = useRef(false);
  const uiScaleRef = useRef(settings.uiScale);
  const { activeProfile } = useProfiles();
  const kid = activeProfile?.kid ?? null;
  const preview = useThemePreview();
  useEffect(() => {
    startupMarkOnce("shell.committed");
  }, []);
  useEffect(() => {
    void ensureCuratedLogos();
    const id = window.setTimeout(() => {
      void ensureStaticHeroArt();
      void ensureAwardMaster();
    }, 1500);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    void torrentEngineSetOptions(
      settings.streamCacheDir || null,
      settings.streamCacheRetentionHours,
      settings.streamCacheMaxGb,
      false,
    );
  }, [settings.streamCacheDir, settings.streamCacheRetentionHours, settings.streamCacheMaxGb]);
  const baseLayout = useMemo(
    () => (preview ? preview.layout : activeLayout(settings.theme)),
    [preview, settings.theme],
  );
  const touchApp = isMobilePhoneLayout();
  const mobilePreview = usePhoneShell();
  const layout = mobilePreview ? "mobile-preview" : kid ? "sidebar" : baseLayout;
  const { room: sidebarRoom } = useSidebarRoom();
  const themeHasTopbar =
    mobilePreview ||
    layout === "sidebar" ||
    layout === "dracula" ||
    layout === "nord" ||
    layout === "forest" ||
    layout === "stremio";

  // Avoid mounting a second feed underneath Big Picture, including the first
  // render before the launch effect enters it. Standard still mounts on exit.
  const bpPicker =
    bigPicture && !!picker && !playbackCoversBigPicture({ player: !!player, picker, stackKinds });
  const standardCovered = isTvBuild() && bigPicture && (!picker || bpPicker);
  const skipStandardHome =
    isTvBuild() &&
    (bigPicture ||
      shouldAutoStartBigPicture({
        autoStart: settings.bigPictureAutoStart,
        alreadyBooted: bigPictureBootChecked.current,
        kidProfileActive: kid !== null,
      }));
  // Big Picture warms its own routes. Loading the Standard screens too
  // spends LG's first idle frames parsing a second set of views.
  useViewPreloader(settings.tmdbKey, skipStandardHome);

  useEffect(() => {
    if (topKind === "home" && !skipStandardHome) return;
    onReady?.();
  }, [onReady, topKind, skipStandardHome]);

  const backFromPage = useCallback(() => {
    // As "Back" in the source list, which ends on the title and not where playback began.
    if (picker && !hasBackHandlers()) exitPickerToDetail(picker.meta);
    else goBack();
  }, [goBack, picker, exitPickerToDetail]);

  useEffect(() => {
    if (!isAndroid() || (!touchApp && !isAndroidTvBuild())) return;
    const bpBack = bigPicture && !player && (!picker || bpPicker);
    // Back from any other tab leads Home. Home, or a child's start page, leaves Android's own
    // task switching in place.
    const atHome = topKind === (kid ? "kids" : "home");
    let listener: ReturnType<typeof onBackButtonPress> | undefined;
    const stop = () => {
      void listener?.then((handle) => handle.unregister()).catch(() => {});
      listener = undefined;
    };
    const sync = () => {
      // Tabs such as Manga keep their own pages, which are not in the view stack.
      if (!bpBack && !searchOpen && !canGoBack && atHome && !hasInPageBack() && !topBackLayer())
        return stop();
      listener ??= onBackButtonPress(() => {
        // The big-screen player keeps its menus on the same stack. An Escape sent into one closed
        // it and then left the film as well.
        if (bpBack || (bigPicture && document.querySelector("[data-bp-player-surface]")))
          void import("@/views/big-picture/bp-back").then(({ runBpBack }) => runBpBack());
        else {
          // Android's Back is not a key press, so nothing else checks where the highlight went.
          settleFocusAfterPress();
          const leave = () => {
            if (searchOpen) setSearchOpen(false);
            else if (!requestAppBack(canGoBack || hasBackHandlers(), backFromPage) && !atHome)
              setView(kid ? "kids" : "home");
          };
          if (!closeTopBackLayer(leave)) leave();
        }
      });
      void listener.catch(() => {});
    };
    sync();
    const unsubscribe = subscribeInPageBack(sync);
    const unwatch = watchBackLayers(sync);
    return () => {
      unsubscribe();
      unwatch();
      stop();
    };
  }, [
    touchApp,
    bigPicture,
    player,
    picker,
    canGoBack,
    bpPicker,
    backFromPage,
    searchOpen,
    setSearchOpen,
    setView,
    topKind,
    kid,
  ]);

  // Where page navigation is switched off, Escape in the source list needs its own way out.
  const listOnTop = topKind === "picker" && !bigPicture;
  useEffect(() => {
    if (!listOnTop) return;
    let covered = false;
    const before = () => {
      covered = topBackLayer() !== null;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || covered) return;
      event.preventDefault();
      const field = event.target instanceof HTMLElement ? event.target : null;
      if (isEditable(field)) field?.blur();
      else stepBack(true, backFromPage);
    };
    window.addEventListener("keydown", before, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", before, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [listOnTop, backFromPage]);

  const handleTvBack = useCallback(
    () => stepBack(canGoBack, backFromPage),
    [canGoBack, backFromPage],
  );

  const handleTvBackToNav = useCallback(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const nav = getNavFocusTarget();
        if (nav) tvFocus(nav);
      }),
    );
  }, []);

  useEffect(() => {
    void releaseBigPictureFullscreen();
  }, []);

  useEffect(() => {
    // Autostart is a launch-only decision. Consume the check on the first run
    // whatever the outcome, so turning the setting on later does not drop the
    // user straight into Big Picture.
    const alreadyBooted = bigPictureBootChecked.current;
    bigPictureBootChecked.current = true;
    const go = shouldAutoStartBigPicture({
      autoStart: settings.bigPictureAutoStart,
      alreadyBooted,
      kidProfileActive: kid !== null,
    });
    if (!go) return;
    // Move Harbor onto the chosen monitor before entering Big Picture, so the
    // fullscreen that follows binds to that display. Automatic skips the move
    // and leaves the window where the window-state plugin restored it.
    const display = settings.bigPictureDisplay;
    if (display.mode === "explicit") {
      void moveMainToMonitor(display.monitor).then(() => enterBigPicture());
      return;
    }
    enterBigPicture();
  }, [settings.bigPictureAutoStart, settings.bigPictureDisplay, kid, mobilePreview]);

  // The splash runs before settings load: it reads the scale and the autostart from these hints.
  useEffect(() => {
    updateBootHints({
      uiScale: settings.uiScale,
      bigPicture: shouldAutoStartBigPicture({
        autoStart: settings.bigPictureAutoStart,
        alreadyBooted: false,
        kidProfileActive: kid !== null,
      }),
    });
  }, [settings.uiScale, settings.bigPictureAutoStart, kid]);

  useKeyboardNavigation({
    enabled: settings.tvNavigation && !playsInHarbor(player) && !bigPicture,
    wrap: false,
    onBack: handleTvBack,
    onBackToNav: handleTvBackToNav,
  });

  const page = `${topKind} ${meta?.id ?? ""}`;
  const lastPage = useRef({ page, navDepth });
  useEffect(() => {
    const last = lastPage.current;
    lastPage.current = { page, navDepth };
    turnTvPage(
      navDepth,
      navDepth < last.navDepth || (navDepth === last.navDepth && page === last.page),
    );
    if (!settings.tvNavigation || searchOpen || topKind === "player" || picker || bigPicture)
      return;
    const active = document.activeElement;
    const webOS = isTvBuild();
    if (
      !webOS &&
      active instanceof HTMLElement &&
      (active === document.body || !isVisible(active))
    ) {
      active.blur();
    }
    let timerId: number | null = null;
    let attempts = 0;

    const tryFocus = () => {
      const current = document.activeElement;
      if (current instanceof HTMLElement && current !== document.body && isVisible(current)) {
        return;
      }
      if (webOS && current instanceof HTMLElement && current !== document.body) current.blur();
      // A page drawn anew needs a moment until it stands where it was scrolled to.
      focusTvPageDefault({ wait: attempts < 15, navFallback: attempts >= 10 });
      const after = document.activeElement;
      if (
        (!after || after === document.body || !isVisible(after as HTMLElement)) &&
        attempts++ < 25
      ) {
        timerId = window.setTimeout(tryFocus, 100);
      }
    };

    const cancelFocus = afterFocusLayout(document.documentElement, tryFocus);
    return () => {
      cancelFocus();
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [settings.tvNavigation, topKind, navDepth, page, searchOpen, picker, bigPicture]);

  useEffect(() => {
    SFX.setTheme(settings.soundTheme);
    const volume = settings.sfxVolume ?? 50;
    SFX.setVolume(volume / 100);
  }, [settings.soundTheme, settings.sfxVolume]);

  useEffect(() => {
    if (settings.soundTheme === "none") return;
    const initAudio = () => SFX.init();
    window.addEventListener("pointerdown", initAudio, { once: true });
    window.addEventListener("keydown", initAudio, { once: true });

    const onMouseOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const interactive = target.closest(
        'a[href], button, [data-focusable="true"], [role="button"]',
      ) as HTMLElement | null;

      if (!interactive) return;

      const related = e.relatedTarget as Node | null;
      if (related && interactive.contains(related)) return;

      SFX.hover();
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const btn = target.closest(
        'button, a[href], [data-focusable="true"], [role="button"]',
      ) as HTMLElement | null;

      if (!btn) return;

      const isCloseAction =
        (btn.getAttribute("aria-label") || "").toLowerCase().includes("back") ||
        btn.matches(
          "[data-harbor-back], [data-back], [data-close], [data-tv-modal-close], .close-btn, .back-btn",
        ) ||
        !!btn.closest(
          "[data-harbor-back], [data-back], [data-close], [data-tv-modal-close], .close-btn, .back-btn",
        );

      const isMovieCard =
        btn.hasAttribute("data-media-card") ||
        btn.hasAttribute("data-movie-card") ||
        btn.classList.contains("media-card") ||
        !!btn.querySelector("img") ||
        !!btn.closest("[data-tv-hero-zone]");

      const isMenuOrSettings = !!btn.closest(
        '.settings-panel, [role="menu"], [role="dialog"], [data-settings-root], [data-settings-panel]',
      );

      if (isCloseAction) {
        SFX.close();
        return;
      }

      if (isMovieCard || isMenuOrSettings) {
        SFX.open();
        return;
      }

      SFX.click();
    };
    window.addEventListener("mouseover", onMouseOver);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("pointerdown", initAudio);
      window.removeEventListener("keydown", initAudio);
      window.removeEventListener("mouseover", onMouseOver);
      window.removeEventListener("click", onClick, true);
    };
  }, [settings.soundTheme]);

  useEffect(() => {
    startWriteQueueFlusher();
    return startMaintenance();
  }, []);
  useEffect(startMarksRetry, []);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 3) {
        if (requestAppBack(canGoBack || hasBackHandlers(), goBack)) e.preventDefault();
      } else if (e.button === 4 && canGoForward) {
        e.preventDefault();
        goForward();
      }
    };
    window.addEventListener("mousedown", onMouseDown, true);
    return () => window.removeEventListener("mousedown", onMouseDown, true);
  }, [canGoBack, goBack, canGoForward, goForward]);

  useEffect(() => {
    uiScaleRef.current = settings.uiScale;
  }, [settings.uiScale]);

  useEffect(() => {
    const setUiScale = (next: number) => {
      const uiScale = clampUiScale(next);
      if (uiScale !== uiScaleRef.current) {
        uiScaleRef.current = uiScale;
        update({ uiScale });
      }
    };
    const stepUiScale = (direction: 1 | -1) => {
      setUiScale(uiScaleRef.current + direction * UI_SCALE_STEP);
    };
    const usesZoomModifier = (e: KeyboardEvent | WheelEvent) => e.ctrlKey || e.metaKey;
    const isDefaultUiScaleUp = (e: KeyboardEvent) =>
      usesZoomModifier(e) && (e.key === "+" || e.key === "=");
    const isDefaultUiScaleDown = (e: KeyboardEvent) =>
      usesZoomModifier(e) && (e.key === "-" || e.key === "_");
    const isDefaultUiScaleReset = (e: KeyboardEvent) => usesZoomModifier(e) && e.key === "0";
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleGlobalKeyboardEvent(e)) return;
      const overrides = settings.hotkeys ?? {};
      const globalMatch = findHotkeyMatch(e, overrides, "Global");
      if (
        globalMatch &&
        globalMatch !== "globalUiScaleUp" &&
        globalMatch !== "globalUiScaleDown" &&
        globalMatch !== "globalUiScaleReset"
      )
        return;
      const uiScaleUpCustom = "globalUiScaleUp" in overrides;
      const uiScaleDownCustom = "globalUiScaleDown" in overrides;
      const uiScaleResetCustom = "globalUiScaleReset" in overrides;
      const matchesUp =
        globalMatch === "globalUiScaleUp" || (!uiScaleUpCustom && isDefaultUiScaleUp(e));
      const matchesDown =
        globalMatch === "globalUiScaleDown" || (!uiScaleDownCustom && isDefaultUiScaleDown(e));
      const matchesReset =
        globalMatch === "globalUiScaleReset" || (!uiScaleResetCustom && isDefaultUiScaleReset(e));
      if (!matchesUp && !matchesDown && !matchesReset) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      window.dispatchEvent(new Event(UI_SCALE_ACTIVITY_EVENT));
      if (matchesReset) {
        setUiScale(1);
      } else if (matchesUp) {
        stepUiScale(1);
      } else if (matchesDown) {
        stepUiScale(-1);
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (!usesZoomModifier(e)) return;
      e.preventDefault();
      e.stopPropagation();
      window.dispatchEvent(new Event(UI_SCALE_ACTIVITY_EVENT));
      stepUiScale(e.deltaY < 0 ? 1 : -1);
    };
    let wheelBound = false;
    const bindWheel = () => {
      if (wheelBound) return;
      wheelBound = true;
      window.addEventListener("wheel", onWheel, { capture: true, passive: false });
    };
    const unbindWheel = () => {
      if (!wheelBound) return;
      wheelBound = false;
      window.removeEventListener("wheel", onWheel, true);
    };
    const onModKey = (e: KeyboardEvent) => {
      if (usesZoomModifier(e)) bindWheel();
      else unbindWheel();
    };
    const onPinchWheel = (e: WheelEvent) => {
      if (wheelBound || !usesZoomModifier(e)) return;
      window.dispatchEvent(new Event(UI_SCALE_ACTIVITY_EVENT));
      stepUiScale(e.deltaY < 0 ? 1 : -1);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keydown", onModKey, true);
    window.addEventListener("keyup", onModKey, true);
    window.addEventListener("blur", unbindWheel);
    window.addEventListener("wheel", onPinchWheel, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keydown", onModKey, true);
      window.removeEventListener("keyup", onModKey, true);
      window.removeEventListener("blur", unbindWheel);
      window.removeEventListener("wheel", onPinchWheel);
      unbindWheel();
    };
  }, [settings.hotkeys, update]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleGlobalKeyboardEvent(e)) return;
      if (findHotkeyMatch(e, settings.hotkeys ?? {}, "Global") !== "globalSettingsOpen") return;
      e.preventDefault();
      if (playsInHarbor(player)) return;
      if (document.querySelector('[data-harbor-multiview-active="true"]')) return;
      e.stopPropagation();
      if (e.repeat) return;
      openSettings();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openSettings, player, settings.hotkeys]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleGlobalKeyboardEvent(e)) return;
      if (e.repeat) return;
      if (findHotkeyMatch(e, settings.hotkeys ?? {}, "Global") === "globalWindowFullscreen") {
        e.preventDefault();
        void toggleWindowFullscreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settings.hotkeys]);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    void reconcilePendingTorrentRemovals();
    void reconcilePrewarmTorrents();
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("harbor://app-closing", async () => {
        await Promise.all([
          flushCloudSync().catch(() => {}),
          flushPendingTorrentRemovals().catch(() => {}),
        ]);
        const durableFlush = await flushDurableStore();
        if (durableFlush === "failed") {
          console.error(
            "[durable-store] could not flush before close; user-data.json may be stale",
          );
        }
        // A failed durable flush is logged, but the window must still acknowledge the close or
        // the native side waits forever.
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("harbor_flush_done").catch(() => {});
      }).then((rawUnlisten) => {
        const u = makeSafeTauriUnlisten(rawUnlisten);
        if (cancelled) u();
        else unlisten = u;
      }),
    );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const w = window as unknown as { harbor?: Record<string, unknown> };
    const tryViewMyProfile = () => {
      const handle = currentAuthor()?.handle?.trim();
      if (!handle) return false;
      requestOpenProfile(handle);
      return true;
    };
    w.harbor = {
      ...w.harbor,
      navigate: (v: string) => setView(v as View),
      back: () => goBack(),
      search: () => setSearchOpen(true),
      openSettings: () => setView("settings"),
      openNotifications: () => openNotificationCenter(),
      openAccountMenu: (el?: unknown) => openAccountMenu(anchorFromElement(el)),
      bigPicture: () => {
        const offer = shouldOfferBigPicture({
          kidProfileActive: kid !== null,
          buttonEnabled: settings.bigPictureButton,
          suppressedByChrome: false,
        });
        if (offer) enterBigPicture();
      },
      tryViewMyProfile,
      viewMyProfile: async () => {
        if (tryViewMyProfile()) return;
        await fetchMe().catch(() => {});
        tryViewMyProfile();
      },
      unreadCount: () => getUnreadCount(),
      onUnread: (cb: (count: number) => void) =>
        typeof cb === "function" ? subscribeUnread(cb) : () => {},
    };
  }, [setView, goBack, setSearchOpen, kid, mobilePreview, settings.bigPictureButton]);

  useEffect(() => {
    if (topKind !== "live") {
      void import("@/lib/multiview/bridge").then(({ mvStopAll }) => mvStopAll().catch(() => {}));
    }
  }, [topKind]);

  useEffect(() => {
    void import("@/lib/addon-store").then(({ seedDefaultAddonsIfFirstRun }) =>
      seedDefaultAddonsIfFirstRun(),
    );
  }, []);

  useEffect(() => {
    let dispose: (() => void) | null = null;
    void import("@/lib/deep-link").then(
      ({
        startDeepLinkBridge,
        onDeepLinkInstall,
        onDeepLinkOpen,
        onDeepLinkOpenList,
        onDeepLinkOpenMusic,
        onOpenLocalFile,
        onOpenProfileEdit,
        isProfileEditUrl,
      }) => {
        void startDeepLinkBridge().then((stopBridge) => {
          const stopListener = onDeepLinkInstall((rawUrl) => {
            if (window.__harborInstallerOpen) return;
            if (isProfileEditUrl(rawUrl)) return;
            setView("addons");
          });
          const stopOpen = onDeepLinkOpen(({ type, id, videoId }) => {
            if (type === "person") {
              const personId = Number(id);
              if (Number.isInteger(personId) && personId > 0) openPerson(personId);
              return;
            }
            if (type === "manga") {
              openManga(id);
              return;
            }
            if (type === "ebook") {
              openEBook(id);
              return;
            }
            const hint = parseDeepLinkEpisode(videoId);
            openMeta(
              { id, type: type as MetaType, name: "" },
              hint ? { episodeHint: hint } : undefined,
            );
          });
          const stopOpenList = onDeepLinkOpenList(({ handle, listId }) => {
            openList(handle, listId);
          });
          const stopOpenMusic = onDeepLinkOpenMusic((link) => {
            setView("music");
            void Promise.all([
              import("@/lib/music/navigation"),
              import("@/lib/music/deep-link"),
            ]).then(([{ requestMusicSearch }, { musicDeepLinkQuery }]) =>
              requestMusicSearch(musicDeepLinkQuery(link)),
            );
          });
          const stopEdit = onOpenProfileEdit(() => {
            const handle = currentAuthor()?.handle;
            if (handle) requestEditProfile(handle);
          });
          const stopFile = onOpenLocalFile((path) => {
            const name = (path.replace(/\\/g, "/").split("/").pop() || "Video").replace(
              /\.[^.]+$/,
              "",
            );
            openPlayer({
              meta: { id: `local:${path}`, type: "movie", name },
              url: path,
              title: name,
              notWebReady: true,
            });
          });
          dispose = () => {
            stopBridge();
            stopListener();
            stopOpen();
            stopOpenList();
            stopOpenMusic();
            stopEdit();
            stopFile();
          };
        });
      },
    );
    return () => {
      dispose?.();
    };
  }, [setView, openMeta, openPlayer, openList, openPerson, openManga, openEBook]);

  useEffect(() => {
    if (topKind === "anime" && settings.hideContent.anime) setView("home");
  }, [topKind, settings.hideContent.anime, setView]);

  useEffect(() => {
    if (!kid || playsInHarbor(player)) return;
    const allowed =
      topKind === "kids" ||
      topKind === "meta" ||
      topKind === "picker" ||
      topKind === "grid" ||
      topKind === "folder-hub" ||
      topKind === "collection";
    if (!allowed) setView("kids");
  }, [kid, player, topKind, setView]);

  useEffect(() => {
    if (!activeProfile) return;
    if (activeProfile.kid) {
      setView("kids");
    } else if (topKind === "kids") {
      setView("home");
    }
  }, [activeProfile?.id]);

  const playerActive = !!player && !player.sportsDocked && !player.pipDocked;
  useEffect(() => setNativeMemoryActive(playerActive), [playerActive]);
  const previousTopKind = useRef(topKind);
  useEffect(() => {
    if (previousTopKind.current === "player" && topKind === "meta") notifyTrackerStatusChanged();
    previousTopKind.current = topKind;
  }, [topKind]);
  useEffect(() => {
    if (!playerActive) void exitWindowFullscreenOnPlayerClose();
  }, [playerActive]);
  const pickerTop = topKind === "picker";
  useWholeWindow(!playerActive && !pickerTop);
  const personTop = topKind === "person";
  const profileTop = topKind === "profile";
  const feedTop = topKind === "feed";
  const groupsTop = topKind === "groups";
  const groupTop = topKind === "group";
  const listTop = topKind === "list";
  const collectionTop = topKind === "collection";
  const addonCollectionTop = topKind === "addon-collection";
  const episodeDetailTop = topKind === "episode-detail";
  const collectionsIndexTop = topKind === "collections";
  const collectionsIndexVisited = useRetainedValue(collectionsIndexTop ? true : null);
  const collectionsIndexAlive = useKeepAlive(
    collectionsIndexTop,
    collectionsIndexVisited !== null,
    true,
  );
  const detailTop = topKind === "meta";
  const filterTop = topKind === "filter";
  const brandsTop = topKind === "brands";
  const gridTop = topKind === "grid";
  const folderHubTop = topKind === "folder-hub";
  const awardTop = topKind === "award";
  const animeAwardTop = topKind === "anime-award";
  const curatedListTop = topKind === "curated-list";
  const settingsTop = topKind === "settings";
  const animeTop = topKind === "anime";
  const discoverTop = topKind === "discover";
  const catalogsTop = topKind === "catalogs";
  const addonsTop = topKind === "addons" || topKind === "addon-detail";
  const calendarTop = topKind === "calendar";
  const wrappedTop = topKind === "wrapped";
  const queueTop = topKind === "queue";
  const serviceTop = topKind === "service";
  const homeTop = topKind === "home";
  const moviesTop = topKind === "movies";
  const kidsTop = topKind === "kids";
  const showsTop = topKind === "shows";
  const installFeatures = useInstallFeatures();
  const installFeaturesReady = useInstallFeaturesReady();
  const musicEnabled = installFeaturesReady && installFeatures.music;
  const musicTop = topKind === "music" && musicEnabled;
  const gamesTop = !touchApp && topKind === "games" && installFeatures.games;
  useEffect(() => {
    if (touchApp && topKind === "games") setView("home");
  }, [touchApp, setView, topKind]);
  const [gamesNavigationOpen, setGamesNavigationOpen] = useState(false);

  useEffect(() => {
    if (!gamesTop) setGamesNavigationOpen(false);
  }, [gamesTop]);
  const libraryTop = topKind === "library";
  const collectionsHubTop = topKind === "collections-hub";
  const sportsEnabled = useSportsEnabled();
  const sportsTop = topKind === "sports" && sportsEnabled;
  useEffect(() => {
    if (!sportsEnabled && (topKind === "sports" || topKind === "match-detail")) setView("live");
  }, [sportsEnabled, topKind, setView]);
  const pluginCatalogues = usePluginCataloguesAvailable();
  const pluginsTop = topKind === "plugins" && pluginCatalogues && installFeatures.plugins;
  useEffect(() => {
    if ((!pluginCatalogues || !installFeatures.plugins) && topKind === "plugins") setView("home");
  }, [pluginCatalogues, installFeatures.plugins, topKind, setView]);
  // A feature the installer was told to leave out hides its tab and cannot be reached by deep
  // links or search results either; the choice lives in harbor-install.json, not here.
  useEffect(() => {
    if (!installFeatures.music && topKind === "music") setView("home");
    if (!installFeatures.games && topKind === "games") setView("home");
    if (!installFeatures.manga && topKind === "manga") setView("home");
    if (!installFeatures.ebook && topKind === "ebook") setView("home");
  }, [
    installFeatures.music,
    installFeatures.games,
    installFeatures.manga,
    installFeatures.ebook,
    topKind,
    setView,
  ]);
  const liveTop = topKind === "live";
  const liveHasSources = usePlaylists().length > 0;
  const standaloneLive = liveTop && liveHasSources;
  const matchDetailTop = topKind === "match-detail";
  const vodTop = topKind === "vod";
  const devicesTop = topKind === "devices";
  const devicesAlive = useIdleEvict(devicesTop);
  const downloadsTop = topKind === "downloads";
  const mangaTop = topKind === "manga" && installFeatures.manga;
  const ebookTop = topKind === "ebook" && installFeatures.ebook;
  const peopleTop = topKind === "people";

  const [immersive, setImmersive] = useState(false);
  useEffect(() => {
    const onImm = (e: Event) => setImmersive((e as CustomEvent<boolean>).detail === true);
    window.addEventListener("harbor:immersive", onImm);
    return () => window.removeEventListener("harbor:immersive", onImm);
  }, []);
  useEffect(() => {
    if (!liveTop && immersive) setImmersive(false);
  }, [liveTop, immersive]);

  useEffect(() => {
    const root = document.documentElement;
    if (playerActive || pickerTop || immersive || settingsTop || chromeHidden)
      root.dataset.chromeHidden = "true";
    else delete root.dataset.chromeHidden;
  }, [playerActive, pickerTop, immersive, settingsTop, chromeHidden]);

  useEffect(() => {
    document.querySelectorAll("[data-harbor-nav]").forEach((el) => {
      el.toggleAttribute("data-active", el.getAttribute("data-harbor-nav") === topKind);
    });
  }, [topKind]);

  const pagesRef = useRef<HTMLDivElement>(null);
  // A TV keeps the old page by itself while the next one is built (setView), and both laid out at
  // once are too much for it.
  const handsOver = !isTvBuild() && !playerActive && !pickerTop && !bigPicture && !immersive;
  usePageHandover(pagesRef, handsOver);

  const layer = (top: boolean) => (top ? "contents harbor-layer-active" : "hidden");
  const parkLayer = (top: boolean) =>
    top
      ? "harbor-layer-active flex min-h-0 min-w-0 flex-1 flex-col"
      : "flex min-h-0 min-w-0 flex-1 flex-col absolute inset-0 invisible pointer-events-none [content-visibility:hidden]";

  const layerProps = (top: boolean) => ({
    className: layer(top),
    inert: !top,
    "data-layer-inactive": !top ? "" : undefined,
  });

  const parkLayerProps = (top: boolean, keepCatalog = false) => {
    // Changing classes or inherited pointer-events makes older webOS
    // recalculate the entire catalog. Keep the flex layer stable while
    // content-visibility removes its children from focus and hit testing.
    if (
      !top &&
      keepCatalog &&
      CSS.supports("content-visibility", "hidden") &&
      CSS.supports("clip-path", "inset(100%)")
    ) {
      return {
        className: parkLayer(true),
        "data-layer-inactive": "",
        "aria-hidden": true,
        style: {
          position: "absolute",
          inset: 0,
          contentVisibility: "hidden",
          clipPath: "inset(100%)",
          opacity: 0,
        } as const,
      };
    }
    return {
      className: parkLayer(top),
      inert: !top,
      "data-layer-inactive": !top ? "" : undefined,
    };
  };

  useEffect(() => {
    if (!musicEnabled) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import("@/lib/music/taskbar-buttons").then(({ startMusicTaskbarButtons }) => {
      if (!disposed) stop = startMusicTaskbarButtons();
    });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [musicEnabled]);
  useEffect(() => {
    if (musicEnabled) {
      void import("@/lib/music/taskbar-buttons").then(({ syncMusicTaskbarArtwork }) =>
        syncMusicTaskbarArtwork(),
      );
    }
  }, [musicEnabled, settings.musicArtworkAppIcon]);
  useMusicOfWhoeverIsThere(musicEnabled);

  const overlayPinned = useOverlayPinned();
  // A quick return from a sidebar catalog can reuse Home's feeds and
  // carousel. Release its drawing surface and honor the usual idle and
  // pressure timers. A stacked Home keeps its original scroll and focus.
  const homeStacked = stackKinds.includes("home");
  // Settings pushes onto the stack. Keep the existing focus and scroll
  // targets without asking the webOS inert polyfill to visit every card.
  const settingsOverHome =
    settingsTop &&
    homeStacked &&
    !skipStandardHome &&
    sceneHomeEnabled() &&
    supportsSceneTheme(settings);
  const keepHomeData =
    !homeStacked &&
    !skipStandardHome &&
    (moviesTop || showsTop || animeTop) &&
    sceneHomeEnabled() &&
    supportsSceneTheme(settings);
  const settingsAlive = useIdleEvict(settingsTop, overlayPinned);
  const musicAlive = useIdleEvict(musicTop);
  // Leaving these pages via the sidebar can otherwise keep library scans
  // and large animated subtrees alive behind the next webOS screen.
  const keepUnstacked = !isTvBuild();
  const gamesAlive = useIdleEvict(gamesTop, stackKinds.includes("games"), keepUnstacked);
  const pluginsAlive = useIdleEvict(pluginsTop);
  const addonsAlive = useIdleEvict(addonsTop);
  const calendarAlive = useIdleEvict(
    calendarTop,
    stackKinds.includes("calendar") && stackKinds.includes("games"),
    keepUnstacked || stackKinds.includes("calendar"),
  );
  const wrappedAlive = useIdleEvict(wrappedTop);
  const queueVisited = useRetainedValue(queueTop ? true : null);
  const queueAlive = useKeepAlive(queueTop, queueVisited !== null, true);
  const serviceAlive = useKeepAlive(serviceTop, serviceTop && !!service);
  // Keep detail state while a child playback or episode-detail screen is on top.
  // Otherwise the keep-alive timer drops the page during playback and Back starts it over.
  const keepDetailAlive =
    topKind === "settings" ||
    stackKinds.includes("episode-detail") ||
    stackKinds.includes("picker") ||
    stackKinds.includes("player");
  const detailAlive = useKeepAlive(detailTop, !!meta, keepDetailAlive);
  const personAlive = useKeepAlive(personTop, personId !== null);
  const profileAlive = useKeepAlive(profileTop, profileHandle !== null);
  const feedAlive = useKeepAlive(feedTop, feedOpen, stackKinds.includes("feed"));
  const groupsAlive = useKeepAlive(groupsTop, groupsOpen, stackKinds.includes("groups"));
  const groupAlive = useKeepAlive(groupTop, groupId !== null);
  const listAlive = useKeepAlive(listTop, listHandle !== null);
  const addonCollectionAlive = useKeepAlive(
    addonCollectionTop,
    !!addonCollectionMeta,
    stackKinds.includes("addon-collection"),
  );
  const retainedCollectionId = useRetainedValue(collectionId);
  const collectionAlive = useKeepAlive(collectionTop, retainedCollectionId !== null, true);
  const episodeDetailAlive = useKeepAlive(
    episodeDetailTop,
    !!episodeDetail,
    stackKinds.includes("episode-detail"),
  );
  const { matchDetailGame, matchDetailEventGames, viewResetVersions } = useView();
  const matchDetailAlive = useKeepAlive(matchDetailTop, !!matchDetailGame);
  const retainedFilter = useRetainedValue(filter);
  const filterAlive = useKeepAlive(filterTop, retainedFilter !== null, true);
  const retainedBrands = useRetainedValue(brands);
  const brandsAlive = useKeepAlive(brandsTop, retainedBrands !== null, true);
  const retainedGrid = useRetainedValue(grid);
  const gridAlive = useKeepAlive(gridTop, retainedGrid !== null, true);
  const folderHubAlive = useKeepAlive(folderHubTop, !!folderHub, stackKinds.includes("folder-hub"));
  const retainedAwardType = useRetainedValue(awardType);
  const awardAlive = useKeepAlive(awardTop, retainedAwardType !== null, true);
  const retainedAnimeAwardSource = useRetainedValue(animeAwardSource);
  const animeAwardAlive = useKeepAlive(animeAwardTop, retainedAnimeAwardSource !== null, true);
  const retainedCuratedListId = useRetainedValue(curatedListId);
  const curatedListAlive = useKeepAlive(curatedListTop, retainedCuratedListId !== null, true);
  const pickerAlive = useKeepAlive(pickerTop, !!picker);
  const kidsAlive = useIdleEvict(kidsTop);
  const libraryAlive = useIdleEvict(libraryTop);
  const collectionsHubAlive = useIdleEvict(collectionsHubTop);
  const sportsAlive = useIdleEvict(sportsTop);
  const liveAlive = useIdleEvict(liveTop);
  const vodAlive = useIdleEvict(vodTop);
  const downloadsAlive = useIdleEvict(downloadsTop);
  const mangaAlive = useIdleEvict(mangaTop);
  const ebookAlive = useIdleEvict(ebookTop);
  const peopleAlive = useIdleEvict(peopleTop);

  const quickLibraryVisible =
    !kid && !kidsTop && !playerActive && !pickerTop && !bigPicture && !immersive && !chromeHidden;
  const mobileNavigationVisible =
    mobilePreview && !playerActive && !pickerTop && !bigPicture && !immersive && !chromeHidden;
  // Keep portal-based controls aligned with the phone dock without asking CSS
  // to search the entire page for a descendant on every catalog update.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-harbor-phone-layout", mobilePreview);
    root.toggleAttribute("data-harbor-phone-nav", mobileNavigationVisible);
    syncThemeLayout();
    return () => {
      root.removeAttribute("data-harbor-phone-layout");
      root.removeAttribute("data-harbor-phone-nav");
    };
  }, [mobilePreview, mobileNavigationVisible]);
  useEffect(() => {
    if (!touchApp || !isAndroid()) return;
    // The settings provider applies the theme after this effect.
    const frame = requestAnimationFrame(paintAndroidBars);
    return () => cancelAnimationFrame(frame);
  }, [touchApp, settings.theme, kid]);
  // A hidden sidebar still subscribes to navigation and starts its animations.
  // The picker can expose Standard even while Big Picture is active.
  const showStandardNav = !skipStandardHome || !!picker;
  const standardSidebar =
    showStandardNav && !playerActive && !standaloneLive && !pickerTop && layout === "sidebar";
  const sidebarShown = standardSidebar && !settingsTop;
  return (
    <GameAccessProvider
      profile={activeProfile?.id ?? "default"}
      enabled={!touchApp && installFeatures.games && !kid && !bigPicture && !playerActive}
      gamesActive={gamesTop}
      onNavigate={openGames}
      onLeave={goBack}
    >
      <div
        data-harbor-shell
        data-mobile-desktop={mobilePreview ? "" : undefined}
        data-mobile-chrome={mobileNavigationVisible ? "" : undefined}
        data-mobile-page={mobilePreview ? topKind : undefined}
        data-sidebar-rail={
          sidebarShown && sidebarRoom === "strip" && !chromeHidden ? "" : undefined
        }
        data-games-library={gamesTop ? "" : undefined}
        data-games-layout={gamesTop ? layout : undefined}
        data-games-navigation={gamesTop && gamesNavigationOpen ? "" : undefined}
        onClickCapture={(event) => {
          if (
            gamesTop &&
            gamesNavigationOpen &&
            (event.target as Element).closest('[data-harbor-nav="games"]')
          ) {
            event.preventDefault();
            event.stopPropagation();
            setGamesNavigationOpen(false);
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLButtonElement>(
                  ".games-library-sidebar:not(.is-collapsed) .games-library-home, .games-library-sidebar.is-collapsed .games-library-collapse",
                )
                ?.focus({ preventScroll: true }),
            );
          }
        }}
        data-kids={kidsTop || kid ? "on" : undefined}
        data-row-cards={settings.rowCardStyle}
        className={`relative flex h-full ${mobilePreview ? "flex-col" : ""}`}
      >
        {/* Keep catalog effects alive so returning from Big Picture doesn't
            clear fetched pages. Its portal and the player live outside here. */}
        <div
          data-harbor-native-backdrop
          data-standard-covered={standardCovered || undefined}
          style={standardCovered ? { display: "none" } : undefined}
          className={`relative flex min-w-0 flex-1 ${mobilePreview ? "min-h-0" : "h-full"}`}
        >
          {standardSidebar && (!settingsTop || settingsOverHome) && (
            <Sidebar parked={settingsTop} />
          )}
          {showStandardNav && (
            <>
              {!settingsTop &&
                !playerActive &&
                !standaloneLive &&
                !pickerTop &&
                layout === "dracula" && <DraculaSidebar />}
              {!settingsTop &&
                !playerActive &&
                !standaloneLive &&
                !pickerTop &&
                layout === "nord" && <NordSidebar />}
              {!settingsTop &&
                !playerActive &&
                !standaloneLive &&
                !pickerTop &&
                layout === "forest" && <ForestSidebar />}
              {!settingsTop &&
                !playerActive &&
                !standaloneLive &&
                !pickerTop &&
                layout === "stremio" && <StremioRail />}
              {!settingsTop &&
                !playerActive &&
                !pickerTop &&
                layout === "midnight" &&
                !immersive && (
                  <ThemeErrorBoundary
                    key={settings.theme.preset}
                    fallback={<TopDock />}
                    onError={() => {
                      MidnightShellLazy = lazy(importMidnightShell);
                    }}
                  >
                    <Suspense fallback={null}>
                      <MidnightShellLazy />
                    </Suspense>
                  </ThemeErrorBoundary>
                )}
              {!settingsTop &&
                !playerActive &&
                !pickerTop &&
                layout === "topdock" &&
                !immersive && <TopDock />}
              {!settingsTop &&
                !playerActive &&
                !pickerTop &&
                layout === "cinematic" &&
                !immersive && <CinematicOverlay />}
              {!settingsTop && !playerActive && !pickerTop && layout === "royal" && !immersive && (
                <RoyalTopbar />
              )}
              {!settingsTop && !playerActive && !pickerTop && layout === "rail" && !immersive && (
                <SideRail />
              )}
              {!playerActive && !pickerTop && layout === "minui" && !immersive && <MinUIDock />}
              {!playerActive &&
                !pickerTop &&
                (layout === "topdock" || layout === "midnight") &&
                !immersive && (
                  <div className={gamesTop ? "games-library-back" : "contents"}>
                    <FloatingBack offsetTop={92} />
                  </div>
                )}
              {!playerActive && !pickerTop && layout === "cinematic" && !immersive && (
                <div className={gamesTop ? "games-library-back" : "contents"}>
                  <FloatingBack offsetTop={92} />
                </div>
              )}
              {!playerActive && !pickerTop && layout === "royal" && !immersive && (
                <div className={gamesTop ? "games-library-back" : "contents"}>
                  <FloatingBack offsetTop={92} />
                </div>
              )}
              {!playerActive && !pickerTop && layout === "rail" && !immersive && (
                <div className={gamesTop ? "games-library-back" : "contents"}>
                  <FloatingBack offsetLeft={settings.sidebarCollapsed ? 88 : 220} offsetTop={28} />
                </div>
              )}
              {!playerActive && !pickerTop && layout === "custom" && !immersive && (
                <div className={gamesTop ? "games-library-back" : "contents"}>
                  <FloatingBack offsetLeft={20} offsetTop={20} />
                </div>
              )}
              {!playerActive && !pickerTop && layout === "custom" && !immersive && (
                <div className="fixed end-3 top-3 z-[120]">
                  <WindowControls />
                </div>
              )}
            </>
          )}
          {musicEnabled && <MusicControls browsing={musicTop} />}
          <DmLauncher playing={playerActive} />
          <UserDiscoveryHost />
          <ShareToDmHost />
          <PartyInviteCenter />
          {!touchApp && !isTvBuild() && !playerActive && <WindowResizeEdges />}
          {!playerActive && !pickerTop && !immersive && !chromeHidden && <QueueBasket />}
          {!mobilePreview && (
            <HybridTitleBar suppressed={playerActive || immersive || chromeHidden} />
          )}
          <div
            ref={pagesRef}
            data-webos-starting-home={skipStandardHome && topKind === "home" ? "" : undefined}
            className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${playerActive ? "invisible" : ""}`}
          >
            <CatalogLifetime
              active={homeTop}
              keepInactive={mobilePreview || homeStacked || keepHomeData}
              stacked={homeStacked && !isTvBuild()}
            >
              {!skipStandardHome && (
                <div
                  key={"home-" + (viewResetVersions["home"] ?? 0)}
                  {...parkLayerProps(homeTop, keepHomeData || settingsOverHome)}
                >
                  <Profiled id="view.home">
                    <Suspense fallback={null}>
                      <SuspendScene.Provider value={keepHomeData}>
                        <MemoSpooktoberHome active={homeTop} onReady={onReady} />
                      </SuspendScene.Provider>
                    </Suspense>
                  </Profiled>
                </div>
              )}
            </CatalogLifetime>
            {settingsAlive && (
              <div {...layerProps(settingsTop)}>
                <Suspense fallback={null}>
                  <Settings visible={settingsTop} />
                </Suspense>
              </div>
            )}
            <CatalogLifetime
              active={animeTop}
              keepInactive={stackKinds.includes("anime")}
              stacked={!isTvBuild()}
            >
              <div key={"anime-" + (viewResetVersions["anime"] ?? 0)} {...layerProps(animeTop)}>
                <Suspense fallback={null}>
                  <AnimeView active={animeTop} />
                </Suspense>
              </div>
            </CatalogLifetime>
            <CatalogLifetime
              active={discoverTop}
              keepInactive={mobilePreview || stackKinds.includes("discover")}
              stacked={stackKinds.includes("discover") && !isTvBuild()}
            >
              <div
                key={"discover-" + (viewResetVersions["discover"] ?? 0)}
                {...parkLayerProps(discoverTop)}
              >
                <Suspense fallback={null}>
                  <Profiled id="view.discover">
                    <Discover active={discoverTop} />
                  </Profiled>
                </Suspense>
              </div>
            </CatalogLifetime>
            <CatalogLifetime
              active={catalogsTop}
              keepInactive={stackKinds.includes("catalogs")}
              stacked={!isTvBuild()}
            >
              <div
                key={"catalogs-" + (viewResetVersions["catalogs"] ?? 0)}
                {...layerProps(catalogsTop)}
              >
                <Suspense fallback={null}>
                  <Profiled id="view.catalogs">
                    <Catalogs active={catalogsTop} />
                  </Profiled>
                </Suspense>
              </div>
            </CatalogLifetime>
            {pluginsAlive && (
              <div
                key={"plugins-" + (viewResetVersions["plugins"] ?? 0)}
                {...layerProps(pluginsTop)}
              >
                <Suspense fallback={null}>
                  <PluginsView active={pluginsTop} />
                </Suspense>
              </div>
            )}
            {addonsAlive && (
              <div key={"addons-" + (viewResetVersions["addons"] ?? 0)} {...layerProps(addonsTop)}>
                <Suspense fallback={null}>
                  <AddonsView active={addonsTop} />
                </Suspense>
              </div>
            )}
            {calendarAlive && (
              <div
                key={"calendar-" + (viewResetVersions["calendar"] ?? 0)}
                {...layerProps(calendarTop)}
              >
                <Suspense fallback={null}>
                  <CalendarView
                    active={calendarTop}
                    gamesAllowed={!touchApp && !kid && GAMES_IN_NAV && installFeatures.games}
                  />
                </Suspense>
              </div>
            )}
            {wrappedAlive && (
              <div
                key={"wrapped-" + (viewResetVersions["wrapped"] ?? 0)}
                {...layerProps(wrappedTop)}
              >
                <Suspense fallback={null}>
                  <WrappedView active={wrappedTop} />
                </Suspense>
              </div>
            )}
            <CatalogLifetime
              active={moviesTop}
              keepInactive={stackKinds.includes("movies")}
              stacked={!isTvBuild()}
            >
              <div key={"movies-" + (viewResetVersions["movies"] ?? 0)} {...layerProps(moviesTop)}>
                <Suspense fallback={null}>
                  <Profiled id="view.movies">
                    <Movies active={moviesTop} />
                  </Profiled>
                </Suspense>
              </div>
            </CatalogLifetime>
            {kidsAlive && (
              <div key={"kids-" + (viewResetVersions["kids"] ?? 0)} {...layerProps(kidsTop)}>
                <Suspense fallback={null}>
                  <Kids active={kidsTop} />
                </Suspense>
              </div>
            )}
            <CatalogLifetime
              active={showsTop}
              keepInactive={stackKinds.includes("shows")}
              stacked={!isTvBuild()}
            >
              <div key={"shows-" + (viewResetVersions["shows"] ?? 0)} {...layerProps(showsTop)}>
                <Suspense fallback={null}>
                  <Shows active={showsTop} />
                </Suspense>
              </div>
            </CatalogLifetime>
            {musicAlive && (
              <div key={"music-" + (viewResetVersions["music"] ?? 0)} className={layer(musicTop)}>
                <Suspense fallback={null}>
                  <MusicView
                    active={musicTop}
                    shellBackAvailable={
                      canGoBack &&
                      !chromeHidden &&
                      !immersive &&
                      (themeHasTopbar || layout === "minui")
                    }
                  />
                </Suspense>
              </div>
            )}
            {gamesAlive && (
              <div key={"games-" + (viewResetVersions["games"] ?? 0)} {...layerProps(gamesTop)}>
                <Suspense
                  fallback={
                    import.meta.env.HARBOR_TV ? (
                      <HarborLoader className="flex-1" />
                    ) : (
                      <GameRouteLoading />
                    )
                  }
                >
                  <GameDockWelcome
                    eligible={gamesTop && quickLibraryVisible && !gamesNavigationOpen}
                  />
                  <GamesView
                    harborNavigationOpen={gamesNavigationOpen}
                    onHarborNavigationChange={setGamesNavigationOpen}
                    shellBackAvailable={
                      canGoBack &&
                      !chromeHidden &&
                      !immersive &&
                      (themeHasTopbar ||
                        [
                          "minui",
                          "topdock",
                          "midnight",
                          "cinematic",
                          "royal",
                          "rail",
                          "custom",
                        ].includes(layout))
                    }
                    cloudKeys={{
                      rd: settings.rdKey,
                      tb: settings.tbKey,
                      pm: settings.pmKey,
                      ad: settings.adKey,
                    }}
                    openSourceSettings={() => openSettings("streaming")}
                    key={activeProfile?.id ?? "default"}
                    active={gamesTop}
                    profileId={activeProfile?.id ?? "default"}
                    openEsports={sportsEnabled ? openSportsEvent : undefined}
                    openSports={sportsEnabled ? () => openSportsEvent() : undefined}
                    openMedia={(target) => {
                      if (target.kind === "book") openEBook(target.id);
                      else
                        openMeta({
                          id: target.id,
                          type: target.kind,
                          name: target.name,
                          poster: target.poster,
                        });
                    }}
                  />
                </Suspense>
              </div>
            )}
            {libraryAlive && (
              <div
                key={"library-" + (viewResetVersions["library"] ?? 0)}
                {...layerProps(libraryTop)}
              >
                <Suspense fallback={null}>
                  <LibraryView active={libraryTop} />
                </Suspense>
              </div>
            )}
            {collectionsHubAlive && (
              <div
                key={"collections-hub-" + (viewResetVersions["collections-hub"] ?? 0)}
                {...layerProps(collectionsHubTop)}
              >
                <Suspense fallback={null}>
                  <CommunityCollectionsView active={collectionsHubTop} />
                </Suspense>
              </div>
            )}
            {liveAlive && (
              <div key={"live-" + (viewResetVersions["live"] ?? 0)} {...layerProps(liveTop)}>
                <Suspense fallback={null}>
                  <LiveView active={liveTop} />
                </Suspense>
              </div>
            )}
            {vodAlive && (
              <div key={"vod-" + (viewResetVersions["vod"] ?? 0)} {...layerProps(vodTop)}>
                <Suspense fallback={null}>
                  <PlaylistVodView active={vodTop} />
                </Suspense>
              </div>
            )}
            {sportsAlive && (
              <div className={parkLayer(sportsTop)}>
                <Suspense fallback={null}>
                  <SportsView active={sportsTop} />
                </Suspense>
              </div>
            )}
            {devicesAlive && (
              <div {...layerProps(devicesTop)}>
                <Suspense fallback={null}>
                  <DevicesView active={devicesTop} />
                </Suspense>
              </div>
            )}
            {downloadsAlive && (
              <div
                key={"downloads-" + (viewResetVersions["downloads"] ?? 0)}
                {...layerProps(downloadsTop)}
              >
                <Suspense fallback={null}>
                  <DownloadsView active={downloadsTop} />
                </Suspense>
              </div>
            )}
            {mangaAlive && (
              <div key={"manga-" + (viewResetVersions["manga"] ?? 0)} {...layerProps(mangaTop)}>
                <Suspense fallback={null}>
                  <MangaView />
                </Suspense>
              </div>
            )}
            {ebookAlive && (
              <div key={"ebook-" + (viewResetVersions["ebook"] ?? 0)} {...layerProps(ebookTop)}>
                <Suspense fallback={null}>
                  <EBookView />
                </Suspense>
              </div>
            )}
            {peopleAlive && (
              <div {...layerProps(peopleTop)}>
                <Suspense fallback={null}>
                  <PeopleView init={peopleInit} />
                </Suspense>
              </div>
            )}
            {queueAlive && (
              <div {...layerProps(queueTop)}>
                <Suspense fallback={null}>
                  <QueueView />
                </Suspense>
              </div>
            )}
            {serviceAlive && service && (
              <div {...layerProps(serviceTop)}>
                <Suspense fallback={null}>
                  <ServiceView key={service} service={service} />
                </Suspense>
              </div>
            )}
            {detailAlive && meta && (
              <div {...layerProps(detailTop)}>
                <Suspense fallback={null}>
                  {kid ? (
                    <KidsDetailView
                      key={`kid-meta-${meta.id}`}
                      meta={meta}
                      episodeHint={metaEpisodeHint ?? undefined}
                    />
                  ) : (
                    <DetailView
                      key={`meta-${meta.id}`}
                      meta={meta}
                      active={detailTop && !player && !bigPicture}
                      liveContext={metaLiveContext}
                      episodeHint={metaEpisodeHint ?? undefined}
                    />
                  )}
                </Suspense>
              </div>
            )}
            {personAlive && personId !== null && (
              <div {...layerProps(personTop)}>
                <Suspense fallback={null}>
                  <PersonView key={`person-${personId}`} personId={personId} />
                </Suspense>
              </div>
            )}
            {profileAlive && profileHandle !== null && (
              <div {...layerProps(profileTop)}>
                <Suspense fallback={null}>
                  <ProfileView
                    key={`profile-${settings.accountProvider}-${profileHandle}`}
                    handle={profileHandle}
                    onOpenProfile={requestOpenProfile}
                    onOpenMeta={(id, kind, hint) => {
                      if (kind === "manga") {
                        openManga(id);
                        return;
                      }
                      openMeta(profileMediaMeta(id, kind, hint));
                    }}
                  />
                </Suspense>
              </div>
            )}
            {feedAlive && (
              <div {...layerProps(feedTop)}>
                <Suspense fallback={null}>
                  <FeedView onOpenProfile={requestOpenProfile} />
                </Suspense>
              </div>
            )}
            {groupsAlive && (
              <div {...layerProps(groupsTop)}>
                <Suspense fallback={null}>
                  <GroupsView />
                </Suspense>
              </div>
            )}
            {groupAlive && groupId !== null && (
              <div {...layerProps(groupTop)}>
                <Suspense fallback={null}>
                  <GroupView
                    key={`group-${groupId}`}
                    id={groupId}
                    onOpenProfile={requestOpenProfile}
                  />
                </Suspense>
              </div>
            )}
            {listAlive && listHandle !== null && listId !== null && (
              <div {...layerProps(listTop)}>
                <Suspense fallback={null}>
                  <SharedListView
                    key={`list-${listHandle}-${listId}`}
                    handle={listHandle}
                    listId={listId}
                    onOpenProfile={requestOpenProfile}
                    onOpenMeta={(id, kind, hint) => {
                      if (kind === "manga") {
                        openManga(id);
                        return;
                      }
                      openMeta(profileMediaMeta(id, kind, hint));
                    }}
                  />
                </Suspense>
              </div>
            )}
            {collectionAlive && retainedCollectionId !== null && (
              <div {...layerProps(collectionTop)}>
                <Suspense fallback={null}>
                  <CollectionView
                    active={collectionTop}
                    key={`collection-${retainedCollectionId}`}
                    collectionId={retainedCollectionId}
                  />
                </Suspense>
              </div>
            )}
            {addonCollectionAlive && addonCollectionMeta && (
              <div {...layerProps(addonCollectionTop)}>
                <Suspense fallback={null}>
                  <AddonCollectionView
                    key={`addon-collection-${addonCollectionMeta.id}`}
                    meta={addonCollectionMeta}
                  />
                </Suspense>
              </div>
            )}
            {episodeDetailAlive && episodeDetail && (
              <div {...layerProps(episodeDetailTop)}>
                <Suspense fallback={null}>
                  <EpisodeDetailView
                    key={`episode-${episodeDetail.seriesId}-${episodeDetail.season}-${episodeDetail.episode}`}
                    seriesId={episodeDetail.seriesId}
                    season={episodeDetail.season}
                    episode={episodeDetail.episode}
                    seriesMeta={episodeDetail.seriesMeta}
                    playback={episodeDetail.playback}
                  />
                </Suspense>
              </div>
            )}
            {filterAlive && retainedFilter && (
              <div {...layerProps(filterTop)}>
                <Suspense fallback={null}>
                  <FilterView
                    active={filterTop}
                    key={filterReactKey(retainedFilter)}
                    filter={retainedFilter}
                  />
                </Suspense>
              </div>
            )}
            {brandsAlive && retainedBrands && (
              <div className={layer(brandsTop)}>
                <Suspense fallback={null}>
                  <BrandsView
                    active={brandsTop}
                    key={`brands-${retainedBrands}`}
                    brand={retainedBrands}
                  />
                </Suspense>
              </div>
            )}
            {matchDetailAlive && matchDetailGame && (
              <div className={layer(matchDetailTop)}>
                <Suspense
                  fallback={
                    <SportsEventSkeleton
                      shellBackAvailable={
                        canGoBack &&
                        !chromeHidden &&
                        !immersive &&
                        (themeHasTopbar || layout === "minui")
                      }
                    />
                  }
                >
                  <SportsAccessGate active={matchDetailTop}>
                    <MatchDetailView
                      key={`match-${matchDetailGame.source ?? "espn"}-${matchDetailGame.league}-${matchDetailGame.id}-${matchDetailEventGames ? "event" : "match"}`}
                      game={matchDetailGame}
                      eventGames={matchDetailEventGames}
                      shellBackAvailable={
                        canGoBack &&
                        !chromeHidden &&
                        !immersive &&
                        (themeHasTopbar || layout === "minui")
                      }
                    />
                  </SportsAccessGate>
                </Suspense>
              </div>
            )}
            {gridAlive && retainedGrid && (
              <div {...layerProps(gridTop)}>
                <Suspense fallback={null}>
                  <GridView
                    active={gridTop}
                    key={`grid-${retainedGrid.title}`}
                    grid={retainedGrid}
                  />
                </Suspense>
              </div>
            )}
            {folderHubAlive && folderHub && (
              <div {...layerProps(folderHubTop)}>
                <Suspense fallback={null}>
                  <FolderHubView
                    key={`folder-hub-${folderHub.sourceId}-${folderHub.folder.id}`}
                    folder={folderHub.folder}
                    sourceId={folderHub.sourceId}
                    active={folderHubTop}
                  />
                </Suspense>
              </div>
            )}
            {collectionsIndexAlive && (
              <div {...layerProps(collectionsIndexTop)}>
                <Suspense fallback={null}>
                  <CollectionsView active={collectionsIndexTop} />
                </Suspense>
              </div>
            )}
            {awardAlive && retainedAwardType && (
              <div {...layerProps(awardTop)}>
                <Suspense fallback={null}>
                  <AwardView
                    active={awardTop}
                    key={`award-${retainedAwardType}`}
                    awardType={retainedAwardType}
                  />
                </Suspense>
              </div>
            )}
            {animeAwardAlive && retainedAnimeAwardSource && (
              <div {...layerProps(animeAwardTop)}>
                <Suspense fallback={null}>
                  <AnimeAwardView
                    active={animeAwardTop}
                    key={`anime-award-${retainedAnimeAwardSource}`}
                    sourceId={retainedAnimeAwardSource}
                  />
                </Suspense>
              </div>
            )}
            {curatedListAlive && retainedCuratedListId && (
              <div {...layerProps(curatedListTop)}>
                <Suspense fallback={null}>
                  <CuratedListView
                    active={curatedListTop}
                    key={`curated-list-${retainedCuratedListId}`}
                    listId={retainedCuratedListId}
                  />
                </Suspense>
              </div>
            )}
            {pickerAlive && picker && !bpPicker && (
              <div {...layerProps(pickerTop)}>
                <Suspense fallback={null}>
                  <PlayPicker
                    key={`picker-${picker.pickerRevision ?? 0}-${picker.meta.id}-${picker.episode?.season ?? ""}-${picker.episode?.episode ?? ""}-${picker.attempt ?? 0}-${picker.intent ?? "play"}-${picker.seasonEpisodes?.length ?? 0}-${picker.contextRequestId ?? ""}-${picker.continuation?.id ?? ""}-${picker.queueItemId ?? ""}`}
                    meta={picker.meta}
                    queueItemId={picker.queueItemId}
                    episode={picker.episode}
                    autoPlay={picker.intent === "download" ? false : picker.autoPlay}
                    attempt={picker.attempt}
                    intent={picker.intent}
                    seasonEpisodes={picker.seasonEpisodes}
                    resume={picker.resume}
                    remote={picker.remote}
                    continuation={picker.continuation}
                    startPositionMs={picker.startPositionMs}
                    playerActive={playerActive}
                  />
                </Suspense>
              </div>
            )}
            {pickerTop && !bpPicker && !themeHasTopbar && (
              <div className="fixed end-3 top-3 z-[120]">
                <WindowControls />
              </div>
            )}
            {!immersive && !settingsTop && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 z-[31] h-24 bg-gradient-to-b from-canvas/85 via-canvas/40 to-transparent"
              />
            )}
            {showStandardNav &&
              !mobilePreview &&
              !immersive &&
              (themeHasTopbar || (settingsTop && layout !== "minui" && layout !== "custom")) && (
                <Topbar />
              )}
            {!immersive && !playerActive && !pickerTop && layout === "custom" && (
              <div aria-hidden className="harbor-chrome-proxy fixed end-3 top-3 z-[40]">
                <TogetherButton />
              </div>
            )}
            {!immersive && !playerActive && !pickerTop && !bigPicture && layout === "custom" && (
              <div className="harbor-bp-proxy">
                <BigPictureEntryButton hidden={chromeHidden} />
              </div>
            )}
            {!immersive && layout === "rail" && !settingsTop && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 z-[31] h-20 bg-gradient-to-b from-canvas/90 via-canvas/40 to-transparent"
              />
            )}
          </div>
        </div>
        {mobileNavigationVisible && <MobileDesktopNavigation preloadView={preloadMobileView} />}
        {!kid && <PairedDestination key={activeProfile?.id ?? null} />}
        {!touchApp && <GameLibraryDock visible={quickLibraryVisible && !gamesTop} />}
        {player && (
          <Suspense fallback={null}>
            <PlayerView key={playerKey(player)} src={player} />
          </Suspense>
        )}
        {bigPicture && (
          <BpErrorBoundary>
            <Suspense fallback={null}>
              <BigPictureShell />
            </Suspense>
          </BpErrorBoundary>
        )}
        <CustomCodeMount phone={mobilePreview} />
        <ThemeChromeBridge />
        <WebhookLoopMount />
        <SportsReminderLoop />
        <MemoryHud />
        <TabHotkeys />
        <OfflineBanner isHidden={playsInHarbor(player)} />
      </div>
    </GameAccessProvider>
  );
}

export type { Frame };

function NuvioMutationRetryRunner() {
  useEffect(() => startNuvioMutationRetry(), []);
  return null;
}
