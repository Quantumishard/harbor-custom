import { sendPhonePlayback } from "./remote/phone-playback";
import type { SportsGame } from "./sports/espn";
import { filterKey } from "@/views/filter/filter-key";
import type { SectionId } from "@/views/settings/shared";
import type { EsportsMatch } from "./sports/esports-feeds";
import {
  navigateUnderPreview,
  playerKey,
  previewPageStack,
  withoutPlayback,
  withoutTrailingPlayers,
} from "./player/docked-navigation";
import {
  createContext,
  use,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  OWN_PROFILE,
  registerProfileDestination,
  subscribeOpenProfile,
} from "@/lib/social/open-profile";
import { subscribeOpenGroup } from "@/lib/social/open-group";
import { requestOpenUserDiscovery } from "@/lib/social/user-discovery-open";
import { currentAuthor, subscribeAuthor } from "@/lib/theme-auth";
import { isNuvioProviderActive } from "@/lib/nuvio/nuvio-client";
import { useBigPictureActive } from "@/lib/big-picture";
import type { Meta } from "./cinemeta";
import type { EBook } from "./ebook/api";
import type { PeopleDept, RankSource } from "./harbor-rank";
import { profileFromMeta, trackEvent } from "./discover";
import type { StreamingService } from "./settings";
import { useSettings } from "./settings";
import { isTvBuild } from "./platform";
import { useScenePort } from "./scene/scene-page";
import { useSmoothWheel } from "./smooth-scroll";
import { notePagePosition, noteScrollActivity, pagePosition } from "./scroll-activity";
import { useTogether } from "./together/provider";
import { beginMarathonAdvance } from "./fullscreen-state";
import { consumeBack } from "./back-intercept";
import { useSectionBackActive } from "./section-back";
import type { SubtitleLoadMetadata } from "./subtitles/types";
import type { SourceFolder } from "./custom-sources";
import { pickerExitStack, samePickerRequest } from "./picker-return";

export type View =
  | "home"
  | "settings"
  | "anime"
  | "discover"
  | "catalogs"
  | "plugins"
  | "addons"
  | "calendar"
  | "movies"
  | "shows"
  | "music"
  | "games"
  | "kids"
  | "library"
  | "collections-hub"
  | "live"
  | "sports"
  | "vod"
  | "devices"
  | "downloads"
  | "wrapped"
  | "manga"
  | "ebook"
  | "people";

export type PlayEpisode = {
  season: number;
  episode: number;
  name?: string;
  imdbId?: string;
  imdbSeason?: number;
  imdbEpisode?: number;
  absoluteNumber?: number;
  tvdbEpisodeId?: number;
  kitsuStreamId?: string;
  sourceMetaId?: string;
  videoId?: string;
  still?: string;
  overview?: string;
  rating?: number;
  airDate?: string;
  runtime?: number;
};

/** Source identity stays separate from the provider coordinates used for episode details. */
export type EpisodeDetailPlayback = { meta: Meta; episode: PlayEpisode };

export type PlayerSrc = {
  /** true: corner preview; false: expanded preview (Back restores it); absent: regular player. */
  sportsDocked?: boolean;
  /** The video moved to its own window, so the player keeps the session but yields the page. */
  pipDocked?: boolean;
  /** Official provider iframe; handled separately from native/media stream playback. */
  officialBroadcast?: import("./sports/esports-streams").EsportsStream;
  continuation?: import("./playback-history").PlaybackContinuation;
  meta: Meta;
  /** Queue entry that explicitly initiated this playback. */
  queueItemId?: string;
  playbackTraceId?: string;
  proxySessionId?: string;
  historyUrl?: string;
  imdbId?: string;
  imdbIdVerified?: boolean;
  episode?: PlayEpisode;
  /** Last logical episode covered by the physical source. */
  episodeEnd?: number;
  episodeSpan?: import("./episode-span").EpisodeSpan;
  url: string;
  title: string;
  subtitle?: string;
  notWebReady?: boolean;
  isAnime?: boolean;
  subtitles?: Array<{
    url: string;
    lang?: string;
    id?: string;
    /** The path came from the user's local library or a configured home server, not an addon. */
    trustedSource?: boolean;
  }>;
  subtitlePreselect?: {
    off: boolean;
    url?: string;
    lang?: string;
    title?: string;
    metadata?: SubtitleLoadMetadata;
  };
  attempt?: number;
  autoFired?: boolean;
  resume?: boolean;
  /** Play without creating or updating a Stremio cloud-library entry. */
  suppressCloudSync?: boolean;
  startFromZero?: boolean;
  streamRef?: PlayerStreamRef;
  liveProgram?: string;
  isLive?: boolean;
  headers?: Record<string, string>;
  homeServer?: {
    connectionId: string;
    itemId: string;
    versionId: string;
    quality: import("./media-server/types").MediaServerQuality;
    playbackSessionId?: string;
  };
  startPositionMs?: number;
  startPaused?: boolean;
};

export type PlayerStreamRef = {
  /** Selection intent that chose this source; retries reuse it verbatim. */
  selection?: import("./streams/selection").SelectionContext;
  /** The provider's verified identity for the file this source serves. */
  fileIdentity?: import("./streams/selection").FileIdentity;
  /** Exact media filename selected after local/torrent/debrid resolution. */
  resolvedFilename?: string | null;
  /** `resolvedFilename` was built by Harbor for a plugin stream, so subtitle providers don't get it. */
  filenameBuilt?: boolean;
  infoHash?: string | null;
  fileIdx?: number | null;
  addonId?: string | null;
  /** Picker row name, e.g. "[TB+] Comet 1080p". Kept so the switcher can label
   * the playing row before a refreshed duplicate list settles. */
  name?: string | null;
  addonName?: string | null;
  title?: string | null;
  parsedTitle?: string | null;
  resolution?: string | null;
  quality?: string | null;
  releaseGroup?: string | null;
  source?: string | null;
  audioLanguages?: string[] | null;
  size?: number | null;
  /** The played file's OpenSubtitles hash and exact byte size, for subtitle addons. */
  videoHash?: string | null;
  videoSize?: number | null;
  bingeGroup?: string | null;
  cachedSlugs?: string[];
};

export type RemotePick = import("./remote/protocol").RemotePlayback & { onMiss?: () => void };

export type PickerOptions = {
  autoPlay?: boolean;
  attempt?: number;
  intent?: "play" | "download";
  seasonEpisodes?: PlayEpisode[];
  resume?: boolean;
  returnTo?: "previous";
  remote?: RemotePick;
  contextRequestId?: string;
  continuation?: import("./playback-history").PlaybackContinuation;
  queueItemId?: string;
  /** Whatever is picked starts here, as it takes over from a source that broke off. */
  startPositionMs?: number;
};

export type GridSpec = {
  pageLimit?: number;
  naturalCatalog?: import("./catalog-browse").BrowseCatalog;
  title: string;
  fetcher: (page: number, loaded?: number) => Promise<Meta[]>;
  initial?: Meta[];
  /** Last complete page in initial; use 0 for a capped/filtered row preview. */
  initialPage?: number;
  filter?: {
    label: string;
    initialValue?: string;
    options: Array<{
      value: string;
      label: string;
      fetcher: (page: number, loaded?: number) => Promise<Meta[]>;
      initial?: Meta[];
      initialPage?: number;
    }>;
  };
  kidsHero?: { grad: string; art: string; name: string };
};

export type MetaFilter =
  | { kind: "year"; mediaType: "movie" | "tv"; value: number }
  | { kind: "runtime"; mediaType: "movie" | "tv"; value: number }
  | { kind: "genre"; mediaType: "movie" | "tv"; name: string; id: number }
  | { kind: "studio"; mediaType: "movie" | "tv"; name: string; id: number }
  | { kind: "country"; mediaType: "movie" | "tv"; name: string; iso: string }
  | { kind: "language"; mediaType: "movie" | "tv"; name: string; iso: string }
  | { kind: "network"; mediaType: "movie" | "tv"; name: string; id: number };

export type Frame =
  | { kind: "home" }
  | { kind: "settings" }
  | { kind: "anime" }
  | { kind: "discover" }
  | { kind: "catalogs" }
  | { kind: "plugins" }
  | { kind: "addons" }
  | { kind: "addon-detail"; id: string }
  | { kind: "calendar" }
  | { kind: "wrapped" }
  | { kind: "queue" }
  | { kind: "movies" }
  | { kind: "shows" }
  | { kind: "music" }
  | { kind: "games" }
  | { kind: "kids" }
  | { kind: "library" }
  | { kind: "live" }
  | { kind: "sports"; esportsEvent?: EsportsMatch }
  | { kind: "vod" }
  | { kind: "devices" }
  | { kind: "downloads" }
  | { kind: "manga"; mangaId?: string }
  | { kind: "ebook"; ebookId?: string; preview?: EBook }
  | { kind: "people"; source?: RankSource; dept?: PeopleDept; focusSource?: boolean; nonce: number }
  | { kind: "service"; service: StreamingService }
  | {
      kind: "meta";
      meta: Meta;
      liveContext?: boolean;
      episodeHint?: { season: number; episode: number };
      seasonEntryId?: string;
      seasonScrollTop?: number;
    }
  | { kind: "addon-collection"; meta: Meta }
  | {
      kind: "episode-detail";
      seriesId: string;
      season: number;
      episode: number;
      seriesMeta?: Meta;
      playback?: EpisodeDetailPlayback;
    }
  | { kind: "person"; id: number }
  | { kind: "profile"; handle: string; isMyProfile?: boolean }
  | { kind: "feed" }
  | { kind: "groups" }
  | { kind: "group"; id: string }
  | { kind: "list"; handle: string; listId: string }
  | { kind: "collection"; id: number }
  | { kind: "collections" }
  | { kind: "collections-hub" }
  | { kind: "filter"; filter: MetaFilter }
  | { kind: "brands"; brand: "studio" | "network" }
  | { kind: "grid"; grid: GridSpec }
  | { kind: "folder-hub"; folder: SourceFolder; sourceId: string }
  | { kind: "award"; awardType: import("./providers/wikidata").AwardType }
  | { kind: "anime-award"; sourceId: import("./anime-awards").AwardSourceId }
  | { kind: "curated-list"; listId: string }
  | {
      kind: "picker";
      /** Fresh navigation must not reuse the previous picker's async selection state. */
      pickerRevision?: number;
      meta: Meta;
      queueItemId?: string;
      episode?: PlayEpisode;
      autoPlay?: boolean;
      attempt?: number;
      intent?: "play" | "download";
      seasonEpisodes?: PlayEpisode[];
      resume?: boolean;
      returnTo?: "previous";
      remote?: RemotePick;
      contextRequestId?: string;
      continuation?: import("./playback-history").PlaybackContinuation;
      startPositionMs?: number;
    }
  | { kind: "player"; src: PlayerSrc }
  | { kind: "match-detail"; game: SportsGame; eventGames?: SportsGame[] };

type ScrollMode = "save" | "discard";
type ScrollSaver = (mode: ScrollMode) => void;

export type ScrollSnapshot = {
  anchor?: string;
  delta: number;
  fallback: number;
};

/** How long to wait before asking again whether a layer has been laid out, and how many times.
 * A view that is on screen is laid out within a frame or two; anything longer means it is parked
 * and genuinely has no height, so the asking stops rather than running forever. */
const RESTORE_RETRY_MS = 60;
const RESTORE_RETRIES = 20;

export type SettingsSection = SectionId;

export type SettingsDevice = { id: string; name: string; host: string };

type ViewValue = {
  sportsEvent: EsportsMatch | null;
  openGames: () => void;
  openSportsEvent: (event?: EsportsMatch) => void;
  matchDetailGame: SportsGame | null;
  matchDetailEventGames: SportsGame[] | undefined;
  openMatchDetail: (game: SportsGame, eventGames?: SportsGame[]) => void;
  view: View;
  setView: (v: View) => void;
  viewResetVersions: Partial<Record<View, number>>;
  /** `anchor` is the title of the Section or SettingGroup to scroll to, so a link lands on its setting. */
  openSettings: (
    section?: SettingsSection,
    tab?: string,
    anchor?: string,
    device?: SettingsDevice,
  ) => void;
  settingsSectionRequest: {
    device?: SettingsDevice;
    section: SettingsSection | null;
    tab?: string;
    anchor?: string;
    nonce: number;
  };
  topKind: Frame["kind"];
  topPath: string;
  rootFrame: Frame;
  service: StreamingService | null;
  openService: (s: StreamingService | null) => void;
  meta: Meta | null;
  metaLiveContext: boolean;
  metaEpisodeHint: { season: number; episode: number } | null;
  metaSeasonEntryId: string | null;
  metaHasSeasonScroll: boolean;
  openMeta: (
    m: Meta | null,
    opts?: {
      liveContext?: boolean;
      episodeHint?: { season: number; episode: number };
      seasonEntryId?: string;
      seasonScrollTop?: number;
      exact?: boolean;
    },
  ) => void;
  episodeDetail: {
    seriesId: string;
    season: number;
    episode: number;
    seriesMeta?: Meta;
    playback?: EpisodeDetailPlayback;
  } | null;
  openEpisodeDetail: (
    seriesId: string,
    season: number,
    episode: number,
    seriesMeta?: Meta,
    playback?: EpisodeDetailPlayback,
  ) => void;
  promoteMetaToRoot: () => void;
  personId: number | null;
  openPerson: (id: number | null) => void;
  profileHandle: string | null;
  openProfile: (handle: string) => void;
  feedOpen: boolean;
  openFeed: () => void;
  groupsOpen: boolean;
  openGroups: () => void;
  openUserDiscovery: () => void;
  groupId: string | null;
  openGroup: (id: string) => void;
  listHandle: string | null;
  listId: string | null;
  openList: (handle: string, listId: string) => void;
  collectionId: number | null;
  openCollection: (id: number) => void;
  mangaId: string | null;
  openManga: (mangaId?: string) => void;
  ebookId: string | null;
  ebookPreview?: EBook;
  openEBook: (book?: string | EBook) => void;
  peopleInit: {
    source?: RankSource;
    dept?: PeopleDept;
    focusSource?: boolean;
    nonce: number;
  } | null;
  openPeople: (opts?: { source?: RankSource; dept?: PeopleDept; focusSource?: boolean }) => void;
  addonCollectionMeta: Meta | null;
  openQueue: () => void;
  filter: MetaFilter | null;
  openFilter: (f: MetaFilter) => void;
  brands: "studio" | "network" | null;
  openBrands: (brand: "studio" | "network") => void;
  grid: GridSpec | null;
  openGrid: (g: GridSpec) => void;
  folderHub: { folder: SourceFolder; sourceId: string } | null;
  openFolderHub: (folder: SourceFolder, sourceId: string) => void;
  openCollections: () => void;
  stackKinds: Frame["kind"][];
  awardType: import("./providers/wikidata").AwardType | null;
  openAward: (t: import("./providers/wikidata").AwardType) => void;
  animeAwardSource: import("./anime-awards").AwardSourceId | null;
  openAnimeAward: (s: import("./anime-awards").AwardSourceId) => void;
  curatedListId: string | null;
  openCuratedList: (id: string) => void;
  picker: {
    pickerRevision?: number;
    meta: Meta;
    queueItemId?: string;
    episode?: PlayEpisode;
    autoPlay?: boolean;
    attempt?: number;
    intent?: "play" | "download";
    seasonEpisodes?: PlayEpisode[];
    resume?: boolean;
    returnTo?: "previous";
    remote?: RemotePick;
    contextRequestId?: string;
    continuation?: import("./playback-history").PlaybackContinuation;
    startPositionMs?: number;
  } | null;
  openPicker: (meta: Meta, episode?: PlayEpisode, opts?: PickerOptions) => void;
  player: PlayerSrc | null;
  openPlayer: (src: PlayerSrc) => void;
  replacePlayerSrc: (src: PlayerSrc) => void;
  pendingLiveSrc: PlayerSrc | null;
  confirmLeavePartyForLive: () => void;
  cancelLeavePartyForLive: () => void;
  addonDetailId: string | null;
  openAddonDetail: (id: string) => void;
  navDepth: number;
  canGoBack: boolean;
  goBack: () => void;
  canGoForward: boolean;
  goForward: () => void;
  exitPlayback: () => void;
  setPipDocked: (docked: boolean) => void;
  exitPickerToDetail: (m: Meta) => void;
  exitPlayer: () => void;
  rememberScroll: (key: string, snap: ScrollSnapshot) => void;
  recallScroll: (key: string) => ScrollSnapshot | null;
  registerScrollSave: (save: ScrollSaver) => () => void;
  rememberRowScroll: (key: string, scrollLeft: number) => void;
  recallRowScroll: (key: string) => number | null;
  chromeHidden: boolean;
  setChromeHidden: (b: boolean) => void;
  setNavStack: (updater: (s: Frame[]) => Frame[]) => void;
};

const Ctx = createContext<ViewValue | null>(null);

// Home reads only the reset counter. Taking it from `Ctx` meant every navigation re-rendered the
// whole home feed — measured at ~110ms per click, which was most of the click block.
const HomeResetContext = createContext(0);
const HomeTrailerAllowed = createContext(false);

// Only the slide eligible to play needs a subscription. Adjacent slides
// can preload artwork and trailer URLs without observing navigation.
export function useHomeTrailerAllowed(play: boolean) {
  return play && use(HomeTrailerAllowed);
}

// Pressing Home while on Home goes to the top. Home that is built anew after Back has its place to find.
export function useHomeReset(ref: RefObject<HTMLElement | null>) {
  const tick = useContext(HomeResetContext);
  const seen = useRef(tick);
  useEffect(() => {
    if (seen.current === tick) return;
    seen.current = tick;
    ref.current?.scrollTo({ top: 0, behavior: "auto" });
  }, [tick, ref]);
}

// Stable navigation actions for repeated children. A card reads these instead of the whole view
// context: taking `openMeta` from `Ctx` made every mounted card re-render on any navigation, and
// that cascaded into every poster (the profiler attributed ~4,800 poster renders to it).
type ViewActions = Pick<
  ViewValue,
  | "openMeta"
  | "openPicker"
  | "openPlayer"
  | "openCollection"
  | "openCollections"
  | "openService"
  | "openManga"
  | "openGrid"
  | "rememberRowScroll"
  | "recallRowScroll"
  | "rememberScroll"
  | "recallScroll"
  | "registerScrollSave"
>;

const ViewActionsContext = createContext<ViewActions | null>(null);

export function useViewActions(): ViewActions {
  const actions = useContext(ViewActionsContext);
  if (!actions) throw new Error("useViewActions outside ViewProvider");
  return actions;
}

/** Every row on the page writes its name and its place into `detail`, a `Map<string, number>`. */
export const KEEP_ROW_PLACES = "harbor:keep-row-places";
/** Every row on the page goes to the place that is kept for it, or to its start. */
export const FIND_ROW_PLACES = "harbor:find-row-places";

const STACK_MAX = 30;
const SCROLL_MEM_MAX = 200;

function pushFrame(cur: Frame[], next: Frame): Frame[] {
  const out = [...cur, next];
  if (out.length <= STACK_MAX) return out;
  return [out[0], ...out.slice(out.length - STACK_MAX + 1)];
}

/** A page keeps its place under this name, and its rows keep theirs under names that begin with it. */
function frameKey(f: Frame): string {
  switch (f.kind) {
    case "match-detail":
      return `match-detail:${f.game.source ?? "espn"}:${f.game.league}:${f.game.id}:${f.eventGames ? "event" : "match"}`;
    case "home":
      return "home";
    case "settings":
      return "settings";
    case "anime":
      return "anime";
    case "discover":
      return "discover";
    case "catalogs":
      return "catalogs";
    case "plugins":
      return "plugins";
    case "addons":
      return "addons";
    case "addon-detail":
      return `addon-detail:${f.id}`;
    case "calendar":
      return "calendar";
    case "wrapped":
      return "wrapped";
    case "queue":
      return "queue";
    case "movies":
      return "movies";
    case "shows":
      return "shows";
    case "music":
      return "music";
    case "games":
      return "games";
    case "kids":
      return "kids";
    case "library":
      return "library";
    case "live":
      return "live";
    case "sports":
      return "sports";
    case "vod":
      return "vod";
    case "devices":
      return "devices";
    case "downloads":
      return "downloads";
    case "manga":
      return f.mangaId ? `manga:${f.mangaId}` : "manga";
    case "ebook":
      return f.ebookId ? `ebook:${f.ebookId}` : "ebook";
    case "people":
      return "people";
    case "service":
      return `service:${f.service}`;
    case "meta":
      return `meta:${f.meta.id}`;
    case "addon-collection":
      return `addon-collection:${f.meta.id}`;
    case "episode-detail":
      return `episode-detail:${f.seriesId}:${f.season}:${f.episode}`;
    case "person":
      return `person:${f.id}`;
    case "profile":
      return `profile:${f.handle}`;
    case "feed":
      return "feed";
    case "groups":
      return "groups";
    case "group":
      return `group:${f.id}`;
    case "list":
      return `list:${f.handle}:${f.listId}`;
    case "collection":
      return `collection:${f.id}`;
    case "collections":
      return "collections";
    case "collections-hub":
      return "collections-hub";
    case "filter":
      return filterKey(f.filter);
    case "brands":
      return `brands:${f.brand}`;
    case "grid":
      return `grid:${f.grid.title}`;
    case "folder-hub":
      return `folder-hub:${f.sourceId}:${f.folder.id}`;
    case "award":
      return `award:${f.awardType}`;
    case "anime-award":
      return `anime-award:${f.sourceId}`;
    case "curated-list":
      return `curated-list:${f.listId}`;
    case "picker": {
      const a = typeof f.attempt === "number" ? `:a${f.attempt}` : "";
      return f.episode
        ? `picker:${f.meta.id}:${f.episode.season}:${f.episode.episode}${a}`
        : `picker:${f.meta.id}${a}`;
    }
    case "player":
      return `player:${f.src.meta.id}:${f.src.url.slice(-32)}`;
  }
}

function rowsNamedAfter(page: string, rows: Map<string, number>) {
  return [...rows].filter(([row]) => row.startsWith(`${page}:`));
}

function syncFrameKey(f: Frame): string {
  if (f.kind === "player") {
    const id = f.src.meta.id || `local:${f.src.url.slice(-32)}`;
    const ep = f.src.episode;
    return ep ? `player:${id}:${ep.season}:${ep.episode}` : `player:${id}`;
  }
  if (f.kind === "picker") {
    return f.episode
      ? `picker:${f.meta.id}:${f.episode.season}:${f.episode.episode}`
      : `picker:${f.meta.id}`;
  }
  return frameKey(f);
}

function lastOfKind<K extends Frame["kind"]>(
  frames: Frame[],
  kind: K,
): Extract<Frame, { kind: K }> | undefined {
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    if (f.kind === kind) return f as Extract<Frame, { kind: K }>;
  }
  return undefined;
}

export function ViewProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Frame[]>([{ kind: "home" }]);
  const [forwardStack, setForwardStack] = useState<Frame[]>([]);
  const stackRef = useRef(stack);
  const forwardStackRef = useRef(forwardStack);
  // Back and Forward must see the displayed page even when React yields
  // halfway through rendering a replacement catalog.
  useLayoutEffect(() => {
    stackRef.current = stack;
    forwardStackRef.current = forwardStack;
  }, [stack, forwardStack]);
  const [requestedChromeHidden, setChromeHidden] = useState(false);
  // Big Picture is its own full-screen shell, so every layout's nav stands down
  // for it. That is exactly what chromeHidden means to the chrome components,
  // and routing it through here is what finally hides them: the MinUI dock read
  // chromeHidden but nothing ever set it for Big Picture, so it kept painting
  // over the shell as a bordered box.
  const bigPictureActive = useBigPictureActive();
  const sectionBackActive = useSectionBackActive();
  const [homeResetTick, setHomeResetTick] = useState(0);
  const [viewResetVersions, setViewResetVersions] = useState<Partial<Record<View, number>>>({});
  const scrollMem = useRef<Map<string, ScrollSnapshot>>(new Map());
  const rowScrollMem = useRef<Map<string, number>>(new Map());
  const scrollSavers = useRef(new Set<ScrollSaver>());
  const registerScrollSave = useCallback((save: ScrollSaver) => {
    const savers = scrollSavers.current;
    savers.add(save);
    return () => {
      savers.delete(save);
    };
  }, []);
  // A page can be open twice under one name, so every page on the way keeps its own place and those
  // of its rows as well.
  const places = useRef(new WeakMap<Frame, { page?: ScrollSnapshot; rows: Map<string, number> }>());
  const saveScrollBeforeNavigation = useCallback((mode: ScrollMode = "save") => {
    for (const save of scrollSavers.current) save(mode);
    // The page in the menu replaces every page on the way, so nobody comes back to this one.
    if (mode === "discard") return;
    const page = previewPageStack(stackRef.current).at(-1)!;
    const key = frameKey(page);
    const shown = new Map<string, number>();
    window.dispatchEvent(new CustomEvent(KEEP_ROW_PLACES, { detail: shown }));
    const rows = new Map([...rowsNamedAfter(key, rowScrollMem.current), ...shown]);
    places.current.set(page, { page: scrollMem.current.get(key), rows });
  }, []);
  const returnTo = useCallback((page: Frame) => {
    const place = places.current.get(page);
    if (!place) return;
    const key = frameKey(page);
    if (place.page) scrollMem.current.set(key, place.page);
    const rows = rowScrollMem.current;
    for (const [row] of rowsNamedAfter(key, rows)) rows.delete(row);
    for (const [row, left] of place.rows) rows.set(row, left);
  }, []);
  const rememberRowScroll = useCallback((k: string, scrollLeft: number) => {
    rowScrollMem.current.set(k, scrollLeft);
  }, []);
  const recallRowScroll = useCallback((k: string): number | null => {
    const v = rowScrollMem.current.get(k);
    return typeof v === "number" ? v : null;
  }, []);
  const rememberScroll = useCallback((k: string, snap: ScrollSnapshot) => {
    const m = scrollMem.current;
    m.delete(k);
    m.set(k, snap);
    while (m.size > SCROLL_MEM_MAX) {
      const oldest = m.keys().next().value;
      if (oldest === undefined) break;
      m.delete(oldest);
    }
  }, []);
  const recallScroll = useCallback((k: string): ScrollSnapshot | null => {
    const m = scrollMem.current;
    const v = m.get(k);
    if (!v) return null;
    m.delete(k);
    m.set(k, v);
    return v;
  }, []);

  // A page one opens begins at its top, like the pages in the menu. Only Back and Forward go to the
  // place one left. A title has a setting for that, and the streams of one are looked through again.
  const beginAtTop = useCallback((page: Frame) => {
    if (page.kind === "meta" || page.kind === "picker" || page.kind === "player") return;
    // Not opened: the way back from a book puts the books in its place.
    if (page.kind === "ebook" && !page.ebookId) return;
    const key = frameKey(page);
    scrollMem.current.delete(key);
    const rows = rowScrollMem.current;
    for (const [row] of rowsNamedAfter(key, rows)) rows.delete(row);
  }, []);

  const playbackTop = stack[stack.length - 1];
  const top =
    playbackTop.kind === "player" &&
    (playbackTop.src.sportsDocked || playbackTop.src.pipDocked) &&
    stack.length > 1
      ? withoutTrailingPlayers(stack).at(-1)!
      : playbackTop;
  const rootFrame = stack[0];
  // The rows of a page that is still drawn read their places when they were built. By now the
  // places are those of the page one came to, whichever way that was.
  useLayoutEffect(() => {
    window.dispatchEvent(new CustomEvent(FIND_ROW_PLACES));
  }, [top]);

  const view: View = (() => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const f = stack[i];
      if (f.kind === "settings") return "settings";
      if (f.kind === "anime") return "anime";
      if (f.kind === "addons" || f.kind === "addon-detail") return "addons";
      if (f.kind === "discover" || f.kind === "queue") return "discover";
      if (f.kind === "catalogs") return "catalogs";
      if (f.kind === "plugins") return "plugins";
      if (f.kind === "calendar") return "calendar";
      if (f.kind === "wrapped") return "wrapped";
      if (f.kind === "movies") return "movies";
      if (f.kind === "shows") return "shows";
      if (f.kind === "music") return "music";
      if (f.kind === "games") return "games";
      if (f.kind === "kids") return "kids";
      if (f.kind === "library") return "library";
      if (f.kind === "collections-hub") return "collections-hub";
      if (f.kind === "live") return "live";
      if (f.kind === "sports") return "sports";
      if (f.kind === "vod") return "vod";
      if (f.kind === "devices") return "devices";
      if (f.kind === "downloads") return "downloads";
      if (f.kind === "manga") return "manga";
      if (f.kind === "ebook") return "ebook";
      if (f.kind === "people") return "people";
      if (f.kind === "home") return "home";
    }
    return "home";
  })();
  const service = top.kind === "service" ? top.service : null;
  const metaFrame = stack
    .slice()
    .reverse()
    .find((f) => f.kind === "meta");
  const meta = metaFrame && metaFrame.kind === "meta" ? metaFrame.meta : null;
  const metaLiveContext =
    metaFrame && metaFrame.kind === "meta" ? metaFrame.liveContext === true : false;
  const metaHasSeasonScroll = metaFrame?.kind === "meta" && metaFrame.seasonScrollTop != null;
  const metaEpisodeHint =
    metaFrame && metaFrame.kind === "meta" ? (metaFrame.episodeHint ?? null) : null;
  const metaSeasonEntryId =
    metaFrame && metaFrame.kind === "meta" ? (metaFrame.seasonEntryId ?? null) : null;
  const personFrame = lastOfKind(stack, "person");
  const personId = personFrame ? personFrame.id : null;
  const profileFrame = lastOfKind(stack, "profile");
  const profileHandle = profileFrame ? profileFrame.handle : null;
  const feedOpen = !!lastOfKind(stack, "feed");
  const groupsOpen = !!lastOfKind(stack, "groups");
  const groupFrame = lastOfKind(stack, "group");
  const groupId = groupFrame ? groupFrame.id : null;
  const listFrame = lastOfKind(stack, "list");
  const listHandle = listFrame ? listFrame.handle : null;
  const listId = listFrame ? listFrame.listId : null;
  const collectionFrame = lastOfKind(stack, "collection");
  const collectionId = collectionFrame ? collectionFrame.id : null;
  const mangaFrame = lastOfKind(stack, "manga");
  const mangaId = mangaFrame ? (mangaFrame.mangaId ?? null) : null;
  const ebookFrame = lastOfKind(stack, "ebook");
  const ebookPreview = ebookFrame?.preview;
  const ebookId = ebookFrame ? (ebookFrame.ebookId ?? null) : null;
  const peopleFrame = lastOfKind(stack, "people");
  const peopleInit = useMemo(
    () =>
      peopleFrame
        ? {
            source: peopleFrame.source,
            dept: peopleFrame.dept,
            focusSource: peopleFrame.focusSource,
            nonce: peopleFrame.nonce,
          }
        : null,
    [peopleFrame?.source, peopleFrame?.dept, peopleFrame?.focusSource, peopleFrame?.nonce],
  );
  const addonCollectionFrame = lastOfKind(stack, "addon-collection");
  const addonCollectionMeta = addonCollectionFrame ? addonCollectionFrame.meta : null;
  const episodeDetail = useMemo(
    () =>
      top.kind === "episode-detail"
        ? {
            seriesId: top.seriesId,
            season: top.season,
            episode: top.episode,
            seriesMeta: top.seriesMeta,
            playback: top.playback,
          }
        : null,
    [
      top.kind,
      top.kind === "episode-detail" ? top.seriesId : "",
      top.kind === "episode-detail" ? top.season : 0,
      top.kind === "episode-detail" ? top.episode : 0,
      top.kind === "episode-detail" ? top.seriesMeta : undefined,
      top.kind === "episode-detail" ? top.playback : undefined,
    ],
  );
  const matchDetailGame = top.kind === "match-detail" ? top.game : null;
  const matchDetailEventGames = top.kind === "match-detail" ? top.eventGames : undefined;
  const sportsEvent = lastOfKind(stack, "sports")?.esportsEvent ?? null;
  const filterFrame = lastOfKind(stack, "filter");
  const filter = filterFrame ? filterFrame.filter : null;
  const brandsFrame = lastOfKind(stack, "brands");
  const brands = brandsFrame ? brandsFrame.brand : null;
  const gridFrame = lastOfKind(stack, "grid");
  const grid = gridFrame ? gridFrame.grid : null;
  const folderHubFrame = lastOfKind(stack, "folder-hub");
  const folderHub = folderHubFrame
    ? { folder: folderHubFrame.folder, sourceId: folderHubFrame.sourceId }
    : null;
  const awardType = top.kind === "award" ? top.awardType : null;
  const picker =
    top.kind === "picker"
      ? {
          pickerRevision: top.pickerRevision,
          meta: top.meta,
          queueItemId: top.queueItemId,
          episode: top.episode,
          autoPlay: top.autoPlay,
          attempt: top.attempt,
          intent: top.intent,
          seasonEpisodes: top.seasonEpisodes,
          resume: top.resume,
          returnTo: top.returnTo,
          remote: top.remote,
          contextRequestId: top.contextRequestId,
          continuation: top.continuation,
          startPositionMs: top.startPositionMs,
        }
      : null;
  const player = playbackTop.kind === "player" ? playbackTop.src : null;
  const canGoBack = previewPageStack(stack).length > 1 || sectionBackActive;
  const canGoForward = forwardStack.length > 0;

  const pop = useCallback(() => {
    if (consumeBack()) return;
    const cur = stackRef.current;
    const pages = previewPageStack(cur);
    if (pages.length <= 1) return;
    saveScrollBeforeNavigation();
    const nextStack = navigateUnderPreview(cur, (frames) => frames.slice(0, -1));
    const nextForwardStack = pushFrame(forwardStackRef.current, pages[pages.length - 1]);
    returnTo(previewPageStack(nextStack).at(-1)!);
    stackRef.current = nextStack;
    forwardStackRef.current = nextForwardStack;
    setStack(nextStack);
    setForwardStack(nextForwardStack);
  }, [returnTo, saveScrollBeforeNavigation]);

  const goForward = useCallback(() => {
    const curForward = forwardStackRef.current;
    const nextFrame = curForward[curForward.length - 1];
    if (!nextFrame) return;
    saveScrollBeforeNavigation();
    const nextForwardStack = curForward.slice(0, -1);
    const nextStack = navigateUnderPreview(stackRef.current, (frames) =>
      pushFrame(frames, nextFrame),
    );
    returnTo(nextFrame);
    stackRef.current = nextStack;
    forwardStackRef.current = nextForwardStack;
    setStack(nextStack);
    setForwardStack(nextForwardStack);
  }, [returnTo, saveScrollBeforeNavigation]);

  const clearForwardStack = useCallback(() => {
    if (forwardStackRef.current.length === 0) return;
    forwardStackRef.current = [];
    setForwardStack([]);
  }, []);

  const setNavStack = useCallback(
    (updater: (s: Frame[]) => Frame[], preserveDock = true, scroll: ScrollMode = "save") => {
      saveScrollBeforeNavigation(scroll);
      if (scroll === "discard") {
        scrollMem.current.clear();
        rowScrollMem.current.clear();
      }
      clearForwardStack();
      setStack((current) => {
        const next = preserveDock ? navigateUnderPreview(current, updater) : updater(current);
        const pages = previewPageStack(current);
        const page = previewPageStack(next).at(-1)!;
        const left = pages.at(-1)!;
        // The page one is on stays as it is, also when it gets a new frame, like one's own profile.
        if (frameKey(page) === frameKey(left)) return next;
        if (pages.includes(page) || places.current.has(page)) returnTo(page);
        else beginAtTop(page);
        return next;
      });
    },
    [beginAtTop, clearForwardStack, returnTo, saveScrollBeforeNavigation],
  );

  const exitPlayback = useCallback(() => setNavStack(withoutPlayback, false), [setNavStack]);

  /** Detached PiP yields the page without ending playback, so the frame stays on the
   *  stack and only stops being the one on screen. */
  const setPipDocked = useCallback(
    (docked: boolean) => {
      setNavStack((s) => {
        const frame = s[s.length - 1];
        if (!frame || frame.kind !== "player") return s;
        if (!!frame.src.pipDocked === docked) return s;
        const player = { ...frame, src: { ...frame.src, pipDocked: docked } };
        // The page that looked for the source would look for it again, and play it in here.
        return [...(docked ? withoutPlayback(s) : s.slice(0, -1)), player];
      }, false);
    },
    [setNavStack],
  );

  const exitPickerToDetail = useCallback(
    (m: Meta) => {
      setNavStack((s) => pickerExitStack(s, m));
    },
    [setNavStack],
  );

  const exitPlayer = useCallback(() => {
    setNavStack((s) => {
      let i = s.length - 1;
      while (i > 0 && s[i].kind === "player") i--;
      const next = s.slice(0, i + 1);
      const top = next[next.length - 1];
      if (top && top.kind === "picker" && top.autoPlay) {
        next[next.length - 1] = { ...top, autoPlay: false };
      }
      return next;
    }, false);
  }, [setNavStack]);

  const [sectionReq, setSectionReq] = useState<ViewValue["settingsSectionRequest"]>({
    section: null,
    nonce: 0,
  });
  useEffect(() => {
    if (top.kind !== "settings" && sectionReq.device) {
      setSectionReq((current) =>
        current === sectionReq ? { section: null, nonce: current.nonce + 1 } : current,
      );
    }
  }, [top.kind, sectionReq]);

  const sectionStacks = useRef<Map<View, Frame[]>>(new Map());
  const setView = useCallback(
    (v: View) => {
      window.__harborProfiler?.recordNav(`view:${v}`);
      const current = withoutTrailingPlayers(stackRef.current);
      if (v === "settings") {
        if (current.at(-1)?.kind !== "settings")
          setNavStack((s) => pushFrame(s, { kind: "settings" }));
        return;
      }
      const currentRoot = current[0]?.kind as View;
      const freshRoot = (): Frame[] =>
        [v === "people" ? { kind: "people", nonce: Date.now() } : { kind: v }] as Frame[];
      let next: Frame[];
      if (currentRoot === v && current.at(-1)?.kind !== "settings") {
        sectionStacks.current.delete(v);
        scrollMem.current.delete(v);
        for (const key of rowScrollMem.current.keys())
          if (key.startsWith(`${v}:`)) rowScrollMem.current.delete(key);
        window.dispatchEvent(
          new CustomEvent("harbor:reset-row-scrolls", { detail: { prefix: `${v}:` } }),
        );
        window.dispatchEvent(new CustomEvent("harbor:scroll-top", { detail: { view: v } }));
        setViewResetVersions((previous) => ({ ...previous, [v]: (previous[v] ?? 0) + 1 }));
        if (v === "home") setHomeResetTick((n) => n + 1);
        next = freshRoot();
      } else {
        if (currentRoot)
          sectionStacks.current.set(
            currentRoot,
            current.filter((frame) => frame.kind !== "settings"),
          );
        next = sectionStacks.current.get(v) ?? freshRoot();
      }
      setNavStack(() => next);
    },
    [setNavStack],
  );

  const openSettings = useCallback(
    (section?: SettingsSection, tab?: string, anchor?: string, device?: SettingsDevice) => {
      setSectionReq((r) => ({ section: section ?? null, tab, anchor, nonce: r.nonce + 1, device }));
      setNavStack((s) => {
        const t = s[s.length - 1];
        if (t.kind === "settings") return s;
        return pushFrame(s, { kind: "settings" });
      });
    },
    [setNavStack],
  );

  const openService = useCallback(
    (s: StreamingService | null) => {
      if (s === null) {
        setNavStack((cur) => {
          scrollMem.current.clear();
          rowScrollMem.current.clear();
          return cur.length === 1 && cur[0].kind === "home" ? cur : [{ kind: "home" }];
        });
        return;
      }
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "service" && t.service === s) return cur;
        return pushFrame(cur, { kind: "service", service: s });
      });
    },
    [setNavStack],
  );

  const promoteMetaToRoot = useCallback(() => {
    setNavStack((s) => {
      if (s.length === 0) return s;
      const top = s[s.length - 1];
      if (top.kind !== "meta") return s;
      const m = top.meta;
      let root: Frame;
      if (m.type === "series" || m.type === "tv") root = { kind: "shows" };
      else if (m.type === "anime") root = { kind: "anime" };
      else root = { kind: "movies" };
      return [root, { kind: "meta", meta: m }];
    });
  }, [setNavStack]);

  const openMeta = useCallback(
    (
      m: Meta | null,
      opts?: {
        liveContext?: boolean;
        episodeHint?: { season: number; episode: number };
        seasonEntryId?: string;
        seasonScrollTop?: number;
        exact?: boolean;
      },
    ) => {
      if (m === null) {
        setNavStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
        return;
      }
      if (m.isCollection) {
        setNavStack((cur) => {
          const t = cur[cur.length - 1];
          if (t.kind === "addon-collection" && t.meta.id === m.id) return cur;
          return pushFrame(cur, { kind: "addon-collection", meta: m });
        });
        return;
      }
      const target = (cur: Frame[]): Frame[] => {
        const t = cur[cur.length - 1];
        if (t.kind === "meta" && t.meta.id === m.id) return cur;
        const returningToSeries =
          t.kind === "episode-detail" && (t.seriesMeta?.id ?? t.seriesId) === m.id;
        if (returningToSeries) {
          // The episode's series link returns to its parent, not another history entry.
          for (let i = cur.length - 2; i >= 0; i--) {
            const frame = cur[i];
            if (frame.kind === "meta" && frame.meta.id === m.id) return cur.slice(0, i + 1);
          }
        }
        return pushFrame(returningToSeries ? cur.slice(0, -1) : cur, {
          kind: "meta",
          meta: m,
          liveContext: opts?.liveContext,
          episodeHint: opts?.episodeHint,
          seasonEntryId: opts?.seasonEntryId,
          seasonScrollTop: opts?.seasonScrollTop,
        });
      };
      if (opts?.seasonScrollTop != null) {
        rememberScroll(`meta:${m.id}`, { delta: 0, fallback: opts.seasonScrollTop });
      }
      // React may run the step below twice, so the title is noted beside it.
      const pages = previewPageStack(stackRef.current);
      if (!pages.includes(target(pages).at(-1)!)) trackEvent(m.id, "open", profileFromMeta(m));
      setNavStack(target);
    },
    [setNavStack],
  );

  const openPerson = useCallback(
    (id: number | null) => {
      if (id === null) {
        setNavStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
        return;
      }
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "person" && t.id === id) return cur;
        return pushFrame(cur, { kind: "person", id });
      });
    },
    [setNavStack],
  );

  const openProfile = useCallback(
    (handle: string, options?: { isMyProfile?: boolean }) => {
      const h = handle.trim().toLowerCase();
      if (!h) return;
      const authorH = currentAuthor()?.handle?.trim().toLowerCase();
      const isMyProfile = options?.isMyProfile === true || (!!authorH && authorH === h);
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "profile" && t.handle === h) {
          if (isMyProfile && !t.isMyProfile) {
            return [...cur.slice(0, -1), { ...t, isMyProfile: true }];
          }
          return cur;
        }
        return pushFrame(cur, { kind: "profile", handle: h, isMyProfile });
      });
    },
    [setNavStack],
  );
  useEffect(() => subscribeOpenProfile(openProfile), [openProfile]);

  useEffect(() => {
    const onProviderChange = (e: Event) => {
      const detail = (e as CustomEvent<{ provider?: string }>).detail;
      const nextProvider = detail?.provider || (isNuvioProviderActive() ? "nuvio" : "stremio");

      const nextHandle =
        currentAuthor()?.handle?.trim().toLowerCase() ||
        (nextProvider === "nuvio" ? OWN_PROFILE : "");

      setNavStack((cur) => {
        let changed = false;
        const next: Frame[] = [];
        for (const frame of cur) {
          if (frame.kind === "profile" && frame.isMyProfile) {
            if (nextHandle) {
              if (frame.handle !== nextHandle) {
                next.push({ ...frame, handle: nextHandle });
                changed = true;
              } else {
                next.push(frame);
              }
            } else {
              changed = true;
            }
          } else {
            next.push(frame);
          }
        }
        if (!changed) return cur;
        return next.length > 0 ? next : [{ kind: "home" }];
      });
    };

    window.addEventListener("harbor:account-provider-changed", onProviderChange);
    return () => window.removeEventListener("harbor:account-provider-changed", onProviderChange);
  }, [setNavStack]);
  // Who signs in to Harbor on My profile goes on with the page of that account.
  useEffect(
    () =>
      subscribeAuthor(() => {
        const handle = currentAuthor()?.handle?.trim().toLowerCase();
        if (!handle) return;
        const standsIn = (f: Frame) => f.kind === "profile" && f.handle === OWN_PROFILE;
        setNavStack((cur) =>
          cur.some(standsIn) ? cur.map((f) => (standsIn(f) ? { ...f, handle } : f)) : cur,
        );
      }),
    [setNavStack],
  );
  useLayoutEffect(
    () => registerProfileDestination(() => (top.kind === "profile" ? top.handle : null)),
    [top],
  );

  const openFeed = useCallback(() => {
    setNavStack((cur) => {
      const t = cur[cur.length - 1];
      if (t.kind === "feed") return cur;
      return pushFrame(cur, { kind: "feed" });
    });
  }, [setNavStack]);

  const openGroups = useCallback(() => {
    setNavStack((cur) => {
      const t = cur[cur.length - 1];
      if (t.kind === "groups") return cur;
      return pushFrame(cur, { kind: "groups" });
    });
  }, [setNavStack]);

  const openUserDiscovery = requestOpenUserDiscovery;

  const openGroup = useCallback(
    (id: string) => {
      const g = id.trim();
      if (!g) return;
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "group" && t.id === g) return cur;
        return pushFrame(cur, { kind: "group", id: g });
      });
    },
    [setNavStack],
  );
  useEffect(() => subscribeOpenGroup(openGroup), [openGroup]);

  const openList = useCallback(
    (handle: string, listId: string) => {
      const h = handle.trim().toLowerCase();
      if (!h || !listId) return;
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "list" && t.handle === h && t.listId === listId) return cur;
        return pushFrame(cur, { kind: "list", handle: h, listId });
      });
    },
    [setNavStack],
  );

  const openQueue = useCallback(() => {
    setNavStack((cur) => {
      const t = cur[cur.length - 1];
      if (t.kind === "queue") return cur;
      return pushFrame(cur, { kind: "queue" });
    });
  }, [setNavStack]);

  const openCollection = useCallback(
    (id: number) => {
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "collection" && t.id === id) return cur;
        return pushFrame(cur, { kind: "collection", id });
      });
    },
    [setNavStack],
  );

  const openManga = useCallback(
    (mangaId?: string) => {
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "manga" && t.mangaId === mangaId) return cur;
        return pushFrame(cur, { kind: "manga", mangaId });
      });
    },
    [setNavStack],
  );

  const openEBook = useCallback(
    (book?: string | EBook) => {
      const preview = typeof book === "object" ? book : undefined;
      const ebookId = typeof book === "string" ? book : preview?.id;
      setNavStack((cur) => {
        const top = cur[cur.length - 1];
        if (top.kind === "ebook") {
          if (top.ebookId === ebookId) return cur;
          return [...cur.slice(0, -1), { kind: "ebook", ebookId, preview }];
        }
        return pushFrame(cur, { kind: "ebook", ebookId, preview });
      });
    },
    [setNavStack],
  );

  const openPeople = useCallback(
    (opts?: { source?: RankSource; dept?: PeopleDept; focusSource?: boolean }) => {
      setNavStack((cur) => {
        const top = cur[cur.length - 1];
        const frame: Frame = {
          kind: "people",
          source: opts?.source,
          dept: opts?.dept,
          focusSource: opts?.focusSource,
          nonce: Date.now(),
        };
        if (top.kind === "people") return [...cur.slice(0, -1), frame];
        return pushFrame(cur, frame);
      });
    },
    [setNavStack],
  );

  const openGames = useCallback(() => {
    setNavStack((cur) => (cur.at(-1)?.kind === "games" ? cur : pushFrame(cur, { kind: "games" })));
  }, [setNavStack]);

  const openSportsEvent = useCallback(
    (event?: EsportsMatch) => {
      setNavStack((cur) =>
        pushFrame(cur, { kind: "sports", ...(event ? { esportsEvent: event } : {}) }),
      );
    },
    [setNavStack],
  );

  const openMatchDetail = useCallback(
    (game: SportsGame, eventGames?: SportsGame[]) => {
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (
          t.kind === "match-detail" &&
          t.game.id === game.id &&
          t.game.league === game.league &&
          t.game.source === game.source &&
          !!t.eventGames === !!eventGames
        )
          return cur;
        return pushFrame(cur, { kind: "match-detail", game, eventGames });
      });
    },
    [setNavStack],
  );

  const openEpisodeDetail = useCallback(
    (
      seriesId: string,
      season: number,
      episode: number,
      seriesMeta?: Meta,
      playback?: EpisodeDetailPlayback,
    ) => {
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (
          t.kind === "episode-detail" &&
          t.seriesId === seriesId &&
          t.season === season &&
          t.episode === episode &&
          t.seriesMeta?.id === seriesMeta?.id &&
          t.playback?.meta.id === playback?.meta.id &&
          t.playback?.episode.season === playback?.episode.season &&
          t.playback?.episode.episode === playback?.episode.episode
        ) {
          return cur;
        }
        return pushFrame(cur, {
          kind: "episode-detail",
          seriesId,
          season,
          episode,
          seriesMeta,
          playback,
        });
      });
    },
    [setNavStack],
  );

  const openAward = useCallback(
    (t: import("./providers/wikidata").AwardType) => {
      setNavStack((cur) => {
        const top = cur[cur.length - 1];
        if (top.kind === "award" && top.awardType === t) return cur;
        return pushFrame(cur, { kind: "award", awardType: t });
      });
    },
    [setNavStack],
  );

  const openAnimeAward = useCallback(
    (s: import("./anime-awards").AwardSourceId) => {
      setNavStack((cur) => {
        const top = cur[cur.length - 1];
        if (top.kind === "anime-award" && top.sourceId === s) return cur;
        return pushFrame(cur, { kind: "anime-award", sourceId: s });
      });
    },
    [setNavStack],
  );

  const openCuratedList = useCallback(
    (id: string) => {
      setNavStack((cur) => {
        const top = cur[cur.length - 1];
        if (top.kind === "curated-list" && top.listId === id) return cur;
        return pushFrame(cur, { kind: "curated-list", listId: id });
      });
    },
    [setNavStack],
  );

  const openFilter = useCallback(
    (f: MetaFilter) => {
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "filter" && filterKey(t.filter) === filterKey(f)) return cur;
        return pushFrame(cur, { kind: "filter", filter: f });
      });
    },
    [setNavStack],
  );

  const openBrands = useCallback(
    (brand: "studio" | "network") => {
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "brands" && t.brand === brand) return cur;
        return pushFrame(cur, { kind: "brands", brand });
      });
    },
    [setNavStack],
  );

  const openGrid = useCallback(
    (g: GridSpec) => {
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "grid" && t.grid.title === g.title) return cur;
        return pushFrame(cur, { kind: "grid", grid: g });
      });
    },
    [setNavStack],
  );

  const openFolderHub = useCallback(
    (folder: SourceFolder, sourceId: string) => {
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (t.kind === "folder-hub" && t.folder.id === folder.id && t.sourceId === sourceId) {
          return cur;
        }
        return pushFrame(cur, { kind: "folder-hub", folder, sourceId });
      });
    },
    [setNavStack],
  );

  const openCollections = useCallback(() => {
    setNavStack((cur) => {
      const t = cur[cur.length - 1];
      if (t.kind === "collections") return cur;
      return pushFrame(cur, { kind: "collections" });
    });
  }, [setNavStack]);

  const pickerRevisionRef = useRef(0);
  const openPicker = useCallback(
    (m: Meta, ep?: PlayEpisode, opts?: PickerOptions) => {
      if (m.id?.startsWith("magnet:")) {
        setNavStack(withoutPlayback);
        return;
      }
      if (
        opts?.intent !== "download" &&
        sendPhonePlayback(
          m,
          ep,
          opts?.continuation?.restart ? false : opts?.resume,
          opts?.continuation?.source,
          opts?.startPositionMs ?? opts?.continuation?.positionMs,
        )
      )
        return;
      if (opts?.autoPlay) beginMarathonAdvance();
      const pickerRevision = ++pickerRevisionRef.current;
      setNavStack((cur) => {
        const t = cur[cur.length - 1];
        if (samePickerRequest(t, m, ep, opts)) {
          return cur;
        }
        return pushFrame(cur, {
          kind: "picker",
          pickerRevision,
          meta: m,
          queueItemId: opts?.queueItemId,
          episode: ep,
          autoPlay: opts?.autoPlay,
          attempt: opts?.attempt,
          intent: opts?.intent,
          seasonEpisodes: opts?.seasonEpisodes,
          resume: opts?.resume,
          returnTo: opts?.returnTo,
          remote: opts?.remote,
          contextRequestId: opts?.contextRequestId,
          continuation: opts?.continuation,
          startPositionMs: opts?.startPositionMs,
        });
      });
    },
    [setNavStack],
  );

  const together = useTogether();
  const togetherRef = useRef(together);
  togetherRef.current = together;
  const [pendingLiveSrc, setPendingLiveSrc] = useState<PlayerSrc | null>(null);
  const pendingLiveSrcRef = useRef<PlayerSrc | null>(null);
  pendingLiveSrcRef.current = pendingLiveSrc;

  const openPlayer = useCallback(
    (src: PlayerSrc) => {
      if (
        sendPhonePlayback(
          src.meta,
          src.episode,
          src.startFromZero ? false : src.resume,
          src.streamRef,
          src.startPositionMs,
        )
      )
        return;
      if (src.meta.id?.startsWith("iptv:") && togetherRef.current.snapshot.state === "joined") {
        setPendingLiveSrc(src);
        return;
      }
      setNavStack((cur) => {
        if (src.sportsDocked) {
          // Switching a docked channel replaces playback; the match stays underneath.
          return pushFrame(withoutTrailingPlayers(cur), { kind: "player", src });
        }
        return pushFrame(cur, { kind: "player", src });
      });
    },
    [setNavStack],
  );

  const confirmLeavePartyForLive = useCallback(() => {
    const src = pendingLiveSrcRef.current;
    setPendingLiveSrc(null);
    if (!src) return;
    togetherRef.current.leaveSession();
    setNavStack((cur) =>
      pushFrame(src.sportsDocked ? withoutTrailingPlayers(cur) : cur, { kind: "player", src }),
    );
  }, [setNavStack]);

  const cancelLeavePartyForLive = useCallback(() => setPendingLiveSrc(null), []);

  const replacePlayerSrc = useCallback(
    (src: PlayerSrc) => {
      setNavStack((cur) => {
        const top = cur[cur.length - 1];
        if (top.kind !== "player") return cur;
        // The same player goes on in the window it has. With another one that window goes.
        const { pipDocked } = top.src;
        const goesOn = pipDocked && playerKey(top.src) === playerKey(src);
        return [...cur.slice(0, -1), { kind: "player", src: goesOn ? { ...src, pipDocked } : src }];
      }, false);
    },
    [setNavStack],
  );

  const openAddonDetail = useCallback(
    (id: string) => {
      setNavStack((cur) => {
        const top = cur[cur.length - 1];
        if (top.kind === "addon-detail" && top.id === id) return cur;
        if (top.kind === "addon-detail") return [...cur.slice(0, -1), { kind: "addon-detail", id }];
        return pushFrame(cur, { kind: "addon-detail", id });
      });
    },
    [setNavStack],
  );

  const addonDetailId = top.kind === "addon-detail" ? top.id : null;

  const topPath = useMemo(() => syncFrameKey(top), [top]);

  const stackKinds = useMemo(() => stack.map((f) => f.kind), [stack]);

  // The full TV player already covers navigation. Only the shared cursors
  // in a Together session follow the transport fading in and out.
  const soloTvPlayer =
    !!player &&
    !player.sportsDocked &&
    !player.pipDocked &&
    isTvBuild() &&
    together.snapshot.state !== "joined";
  const chromeHidden = requestedChromeHidden || bigPictureActive || soloTvPlayer;

  const value = useMemo(
    () => ({
      view,
      setView,
      viewResetVersions,
      openSettings,
      settingsSectionRequest: sectionReq,
      topKind: top.kind,
      topPath,
      rootFrame,
      service,
      openService,
      meta,
      metaLiveContext,
      metaEpisodeHint,
      metaHasSeasonScroll,
      metaSeasonEntryId,
      openMeta,
      promoteMetaToRoot,
      personId,
      openPerson,
      profileHandle,
      openProfile,
      feedOpen,
      openFeed,
      groupsOpen,
      openGroups,
      openUserDiscovery,
      groupId,
      openGroup,
      listHandle,
      listId,
      openList,
      collectionId,
      openCollection,
      mangaId,
      openManga,
      ebookId,
      ebookPreview,
      openEBook,
      peopleInit,
      openPeople,
      addonCollectionMeta,
      episodeDetail,
      openEpisodeDetail,
      openQueue,
      matchDetailGame,
      matchDetailEventGames,
      openMatchDetail,
      sportsEvent,
      openGames,
      openSportsEvent,
      filter,
      openFilter,
      brands,
      openBrands,
      grid,
      openGrid,
      folderHub,
      openFolderHub,
      openCollections,
      stackKinds,
      awardType,
      openAward,
      animeAwardSource: top.kind === "anime-award" ? top.sourceId : null,
      openAnimeAward,
      curatedListId: top.kind === "curated-list" ? top.listId : null,
      openCuratedList,
      picker,
      openPicker,
      player,
      openPlayer,
      replacePlayerSrc,
      pendingLiveSrc,
      confirmLeavePartyForLive,
      cancelLeavePartyForLive,
      addonDetailId,
      openAddonDetail,
      navDepth: stack.length,
      canGoBack,
      goBack: pop,
      canGoForward,
      goForward,
      exitPlayback,
      setPipDocked,
      exitPickerToDetail,
      exitPlayer,
      rememberScroll,
      recallScroll,
      registerScrollSave,
      rememberRowScroll,
      recallRowScroll,
      chromeHidden,
      setChromeHidden,
      setNavStack,
    }),
    [
      view,
      top.kind,
      topPath,
      rootFrame,
      service,
      meta,
      metaLiveContext,
      metaEpisodeHint,
      metaHasSeasonScroll,
      metaSeasonEntryId,
      promoteMetaToRoot,
      personId,
      profileHandle,
      feedOpen,
      openFeed,
      groupsOpen,
      openGroups,
      openUserDiscovery,
      groupId,
      openGroup,
      listHandle,
      listId,
      openList,
      collectionId,
      openCollection,
      mangaId,
      openManga,
      ebookId,
      ebookPreview,
      openEBook,
      peopleInit,
      openPeople,
      addonCollectionMeta,
      episodeDetail,
      openEpisodeDetail,
      filter,
      brands,
      matchDetailGame,
      matchDetailEventGames,
      openMatchDetail,
      sportsEvent,
      openGames,
      openSportsEvent,
      stackKinds,
      awardType,
      homeResetTick,
      viewResetVersions,
      picker,
      player,
      canGoBack,
      canGoForward,
      setView,
      openSettings,
      sectionReq,
      openService,
      openMeta,
      openPerson,
      openProfile,
      openQueue,
      openFilter,
      openBrands,
      grid,
      openGrid,
      folderHub,
      openFolderHub,
      openCollections,
      openAward,
      openAnimeAward,
      openCuratedList,
      openPicker,
      openPlayer,
      replacePlayerSrc,
      pendingLiveSrc,
      confirmLeavePartyForLive,
      cancelLeavePartyForLive,
      pop,
      goForward,
      exitPlayback,
      setPipDocked,
      exitPickerToDetail,
      exitPlayer,
      rememberScroll,
      recallScroll,
      registerScrollSave,
      chromeHidden,
      setNavStack,
    ],
  );

  const actions = useMemo<ViewActions>(
    () => ({
      openMeta,
      openPicker,
      openPlayer,
      openCollection,
      openCollections,
      openService,
      openManga,
      openGrid,
      rememberRowScroll,
      recallRowScroll,
      rememberScroll,
      recallScroll,
      registerScrollSave,
    }),
    [
      openMeta,
      openPicker,
      openPlayer,
      openCollection,
      openCollections,
      openService,
      openManga,
      openGrid,
      rememberRowScroll,
      recallRowScroll,
      rememberScroll,
      recallScroll,
      registerScrollSave,
    ],
  );

  return (
    <Ctx.Provider value={value}>
      <HomeResetContext.Provider value={homeResetTick}>
        <ViewActionsContext.Provider value={actions}>
          <HomeTrailerAllowed.Provider
            value={value.view === "home" && !value.meta && !value.player && !value.picker}
          >
            {children}
          </HomeTrailerAllowed.Provider>
        </ViewActionsContext.Provider>
      </HomeResetContext.Provider>
    </Ctx.Provider>
  );
}

export type PlayerNavigation = Pick<
  ViewValue,
  "openMeta" | "exitPlayer" | "openPicker" | "replacePlayerSrc"
>;
export function usePlayerNavigation(): PlayerNavigation {
  return useView();
}

export function useView() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useView outside ViewProvider");
  return v;
}

// How far a section still is from its place while it slides in.
function entranceShift(anchor: HTMLElement): number {
  if (anchor.getAnimations().length === 0) return 0;
  return new DOMMatrix(getComputedStyle(anchor).transform).m42;
}

function anchorOffsetIn(scrollEl: HTMLElement, anchor: HTMLElement): number {
  return (
    anchor.getBoundingClientRect().top -
    entranceShift(anchor) -
    scrollEl.getBoundingClientRect().top +
    scrollEl.scrollTop
  );
}

function pickAnchor(el: HTMLElement): { key: string; delta: number } | null {
  const anchors = el.querySelectorAll<HTMLElement>("[data-scroll-anchor]");
  if (anchors.length === 0) return null;
  const scrollerTop = el.getBoundingClientRect().top;
  let closest: { key: string; delta: number } | null = null;
  for (const anchor of anchors) {
    const key = anchor.dataset.scrollAnchor;
    if (!key) continue;
    const rect = anchor.getBoundingClientRect();
    if (rect.height === 0) continue;
    const delta = scrollerTop - rect.top;
    if (!closest || (delta >= -1 && (closest.delta < -1 || delta < closest.delta))) {
      closest = { key, delta };
    }
  }
  return closest;
}

function targetForSnap(el: HTMLElement, snap: ScrollSnapshot, allowFallback = true): number | null {
  if (snap.anchor) {
    const sel = `[data-scroll-anchor="${CSS.escape(snap.anchor)}"]`;
    const anchorEl = el.querySelector<HTMLElement>(sel);
    if (anchorEl?.getClientRects().length) {
      return Math.max(0, anchorOffsetIn(el, anchorEl) + snap.delta);
    }
    if (!allowFallback) return null;
  }
  return snap.fallback >= 0 ? snap.fallback : null;
}

// A page that opens at a saved position scrolls by itself at first: the position is put back, and
// again whenever rows replace their placeholders. Counted as a gesture, that would hold the new
// page's cards back to one per frame.
const OPENING_MS = 1000;
const SCROLL_INPUT = ["wheel", "pointerdown", "touchstart"] as const;
// Pages fill in steps, and on a slow PC a second lies between two of them.
const PAGE_AT_REST_MS = 1500;

export function useScrollMemory(
  key: string,
  ref: RefObject<HTMLElement | null>,
  active: boolean = true,
  hideUntilRestored: boolean = false,
  {
    followLayout = false,
    sceneActive = active,
  }: {
    followLayout?: boolean;
    /** Said by the catalog pages. Here every page waits for its rows. */
    rowsArriveLater?: boolean;
    sceneActive?: boolean;
  } = {},
) {
  const { rememberScroll, recallScroll, registerScrollSave } = useViewActions();
  const { settings } = useSettings();
  useSmoothWheel(ref, active && settings.smoothScroll);
  useScenePort(ref, settings, { active: sceneActive, key });
  const pendingReset = useRef<string | null>(null);

  useEffect(() => {
    const onReset = (e: Event) => {
      const detail = (e as CustomEvent<{ view?: string }>).detail;
      if (!detail?.view) return;
      if (detail.view !== key) return;
      const el = ref.current;
      if (!el) return;
      if (isTvBuild()) {
        if (pagePosition(el) !== "moved") return;
        // A sidebar click can precede the commit that reveals the page.
        // Writing to a hidden scrollport forces Blink to lay it out twice.
        if (el.closest("[data-layer-inactive]")) {
          pendingReset.current = key;
          return;
        }
      }
      pendingReset.current = null;
      el.scrollTo({ top: 0, left: 0, behavior: "auto" });
    };
    window.addEventListener("harbor:scroll-top", onReset);
    return () => window.removeEventListener("harbor:scroll-top", onReset);
  }, [key, ref]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !active) return;

    const initialSnap = recallScroll(key);
    if (pendingReset.current === key && !initialSnap)
      el.scrollTo({ top: 0, left: 0, behavior: "auto" });
    pendingReset.current = null;
    const startsAtTop = initialSnap?.fallback === 0 && !initialSnap.anchor;
    // A fresh page or a saved top position needs no layout read during the commit.
    const initialHeight = initialSnap && !startsAtTop ? el.clientHeight : undefined;
    let restoring = initialSnap != null;
    let gesturesFrom = restoring && !startsAtTop ? performance.now() + OPENING_MS : 0;
    let following = restoring && !startsAtTop;
    const openedAt = following ? performance.now() : 0;
    let placedAt: number | null = null;
    const previousOverflowAnchor = following ? el.style.overflowAnchor : "";
    let followSettleId: number | undefined;
    let followDeadline: number | undefined;
    const first = el.firstElementChild;
    const content = first?.matches("[data-scene-reserved],[data-scene-scroll]")
      ? first.nextElementSibling
      : first;
    const observedContent: Element[] = [];
    let settleId: number | null = null;
    let saveTimer: number | null = null;
    let lastScrollAt = 0;
    let parked = initialHeight === 0 || el.closest("[data-layer-inactive]") != null;
    let everVisible = initialHeight !== undefined && !parked;
    let retries = 0;
    let retryId: number | null = null;

    const cancelRetry = () => {
      if (retryId !== null) {
        clearTimeout(retryId);
        retryId = null;
      }
    };

    const initialTarget =
      initialSnap && !startsAtTop && hideUntilRestored ? targetForSnap(el, initialSnap) : undefined;
    const wantsHide = (initialTarget ?? 0) > 8;
    let revealed = !wantsHide;
    const reveal = () => {
      if (revealed) return;
      revealed = true;
      el.style.transition = "opacity 160ms ease-out";
      el.style.opacity = "1";
      window.setTimeout(() => {
        el.style.opacity = "";
        el.style.transition = "";
      }, 220);
    };
    if (wantsHide) el.style.opacity = "0";

    const cancelSettle = () => {
      if (settleId !== null) {
        clearTimeout(settleId);
        settleId = null;
      }
    };

    const armSettle = () => {
      cancelSettle();
      settleId = window.setTimeout(() => {
        stopFollowing();
        restoring = false;
        settleId = null;
        reveal();
      }, 30000);
    };

    const stopFollowing = () => {
      if (!following) return;
      following = false;
      clearTimeout(followSettleId);
      clearTimeout(followDeadline);
      for (const child of observedContent) ro.unobserve(child);
      el.style.overflowAnchor = previousOverflowAnchor;
      el.removeEventListener("wheel", cancelFollow);
      el.removeEventListener("pointerdown", cancelFollow);
      el.removeEventListener("touchstart", cancelFollow);
      window.removeEventListener("keydown", cancelFollow, true);
    };

    const cancelFollow = (event?: Event) => {
      // The key that went back, still on its way or held down, is not meant for this page.
      if (event && (event.timeStamp < openedAt || (event as KeyboardEvent).repeat)) return;
      gesturesFrom = 0;
      stopFollowing();
      restoring = false;
      cancelSettle();
      cancelRetry();
      reveal();
    };

    const tryRestore = (clamp = false, height?: number) => {
      if (!restoring) return;
      const snap = recallScroll(key);
      if (!snap) {
        stopFollowing();
        restoring = false;
        cancelSettle();
        cancelRetry();
        reveal();
        return;
      }
      const viewportHeight = height ?? el.clientHeight;
      if (viewportHeight === 0) {
        /* The layer is parked, or it has just been shown and has not been laid out yet. Giving up
         * here is what loses the position: the effect runs in the same commit that lifts the park,
         * so the element can still report no height, and the resize observer does not fire for a
         * size that never changed - so nothing came back to try again and the view stayed at the
         * top. Asking again is bounded, so a view that is genuinely empty stops asking. */
        if (retryId === null && retries < RESTORE_RETRIES) {
          retries += 1;
          retryId = window.setTimeout(() => {
            retryId = null;
            tryRestore(clamp);
          }, RESTORE_RETRY_MS);
        }
        return;
      }
      const target = targetForSnap(el, snap, !(following && followLayout));
      if (target === null) {
        if (following) return;
        restoring = false;
        cancelSettle();
        cancelRetry();
        reveal();
        return;
      }
      const max = target === 0 ? 0 : el.scrollHeight - viewportHeight;
      if (max < target - 4 && !clamp) {
        if (!following || followLayout) return;
        // Too short: the browser may have moved the page by itself, and the rest has yet to come.
        clearTimeout(followSettleId);
        if (placedAt !== null) placedAt = el.scrollTop;
        if (targetForSnap(el, snap, false) === null) return;
      }
      const offset = Math.min(target, max);
      if (following) {
        placedAt = offset;
        if (Math.abs(el.scrollTop - offset) > 0.5) el.scrollTop = offset;
        reveal();
        clearTimeout(followSettleId);
        // Still to come: the saved section, or on a page that marks none, enough of the page.
        if (snap.anchor ? targetForSnap(el, snap, false) === null : max < target - 4) return;
        followSettleId = window.setTimeout(
          () => {
            stopFollowing();
            tryRestore(true);
          },
          followLayout ? 450 : PAGE_AT_REST_MS,
        );
        return;
      }
      el.scrollTop = offset;
      restoring = false;
      cancelSettle();
      cancelRetry();
      reveal();
    };

    const saveNow = () => {
      if (el.closest("[data-layer-inactive]") || el.clientHeight === 0) return;
      const top = el.scrollTop;
      const anchor = top > 0 ? pickAnchor(el) : null;
      rememberScroll(key, { anchor: anchor?.key, delta: anchor?.delta ?? 0, fallback: top });
    };

    const cancelSave = () => {
      if (saveTimer !== null) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
    };

    const flushSave = () => {
      if (restoring) return;
      cancelSave();
      saveNow();
    };

    const onResize = () => {
      const height = el.clientHeight;
      const hidden = height === 0;
      if (hidden && !parked) {
        parked = true;
        flushSave();
        return;
      }
      if (!hidden && parked) {
        parked = false;
        // Nobody knows its place any more: it was opened again, not gone back to.
        if (!recallScroll(key)) el.scrollTop = 0;
        restoring = true;
        armSettle();
        tryRestore(everVisible, height);
        everVisible = true;
        return;
      }
      if (!hidden) everVisible = true;
      tryRestore(false, height);
    };

    // A single LG wheel detent can take longer than 200ms. Don't measure
    // anchors between detents. Navigation still flushes the position now.
    const tv = isTvBuild();
    if (tv) notePagePosition(el, initialSnap && !startsAtTop ? "moved" : "initial");
    const saveDelay = tv ? 550 : 200;
    const saveAfterScroll = () => {
      saveTimer = null;
      const remaining = saveDelay - (performance.now() - lastScrollAt);
      if (remaining > 1) {
        saveTimer = window.setTimeout(saveAfterScroll, remaining);
        return;
      }
      // Read the position now that the gesture is over, not on every scroll event.
      saveNow();
    };

    const endOpening = () => {
      gesturesFrom = 0;
      window.removeEventListener("keydown", endOpening, true);
    };

    // A focused card or code scrolls without an input. A page that got shorter only hits its end.
    const movedAway = (place: number) => {
      const top = el.scrollTop;
      if (Math.abs(top - place) <= 2) return false;
      return top > place || top < el.scrollHeight - el.clientHeight - 2;
    };

    let savedBeforeNavigation = false;
    const onScroll = () => {
      if (tv) notePagePosition(el, "moved");
      savedBeforeNavigation = false;
      noteScrollActivity(performance.now() >= gesturesFrom);
      if (following && !followLayout && placedAt !== null && movedAway(placedAt)) cancelFollow();
      if (restoring || parked) return;
      lastScrollAt = performance.now();
      saveTimer ??= window.setTimeout(saveAfterScroll, saveDelay);
    };

    // Save while the outgoing layer still has layout, even when navigation happens
    // before the scroll timer or comes from keyboard, controller, or app code.
    const unregisterScrollSave = registerScrollSave((mode) => {
      if (mode === "discard") cancelSave();
      else flushSave();
      savedBeforeNavigation = true;
    });

    const ro = new ResizeObserver(onResize);
    ro.observe(el);
    if (content) ro.observe(content);
    if (gesturesFrom > 0) {
      for (const type of SCROLL_INPUT) el.addEventListener(type, endOpening, { passive: true });
      // A page that follows its layout listens for keys already.
      if (!following) window.addEventListener("keydown", endOpening, true);
    }
    if (following) {
      // Let sections replace their loading placeholders without WebView picking
      // a different scroll anchor. Release the viewport on input or after layout settles.
      el.style.overflowAnchor = "none";
      // The rows of some pages stand beside a hero, not inside the first child.
      let child = content?.nextElementSibling;
      for (; child; child = child.nextElementSibling) {
        observedContent.push(child);
        ro.observe(child);
      }
      if (followLayout) {
        followDeadline = window.setTimeout(() => {
          stopFollowing();
          tryRestore(true);
        }, 2200);
      }
      el.addEventListener("wheel", cancelFollow, { passive: true });
      el.addEventListener("pointerdown", cancelFollow, { passive: true });
      el.addEventListener("touchstart", cancelFollow, { passive: true });
      // On the way down, because the navigation by arrow keys ends its events there.
      window.addEventListener("keydown", cancelFollow, true);
    }
    if (initialSnap) {
      armSettle();
      if (!startsAtTop) tryRestore(false, initialHeight);
    }

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      // Reading the outgoing layer again during commit forces layout of the incoming page.
      if (!savedBeforeNavigation) flushSave();
      stopFollowing();
      cancelSave();
      cancelSettle();
      cancelRetry();
      unregisterScrollSave();
      reveal();
      ro.disconnect();
      el.removeEventListener("scroll", onScroll);
      for (const type of SCROLL_INPUT) el.removeEventListener(type, endOpening);
      endOpening();
    };
  }, [
    active,
    key,
    ref,
    rememberScroll,
    recallScroll,
    registerScrollSave,
    hideUntilRestored,
    followLayout,
  ]);
}

export { frameKey };
