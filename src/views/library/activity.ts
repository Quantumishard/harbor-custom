import type { Tab } from "./shared";

// Shown on Discord. A Record, so a new Tab does not compile without a line of its own.
export const LIBRARY_ACTIVITY: Record<Tab, string> = {
  library: "Browsing their library",
  watchlist: "Browsing their watchlist",
  history: "Browsing their watch history",
  local: "Browsing their local files",
  "media-servers": "Browsing their media servers",
  aiostreams: "Browsing their AIOStreams library",
  torbox: "Browsing their cloud files",
  lists: "Browsing their lists",
  groups: "Browsing their groups",
  favorites: "Browsing their favorites",
  trakt: "Browsing their Trakt library",
  anilist: "Browsing their AniList library",
  simkl: "Browsing their Simkl library",
  publicmetadb: "Browsing their PublicMetaDB library",
  mal: "Browsing their MyAnimeList library",
};
