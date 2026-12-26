import type { UiLanguage } from "@/lib/i18n/languages";

/**
 * Per-title Discord settings. A profile owns every card choice for one show or movie,
 * so a title can be hidden completely or keep only some parts of the card.
 */

export type DiscordTitleKind = "movie" | "series" | "anime";
export const DISCORD_LINK_SITES = [
  { value: "harbor", label: "Harbor" },
  { value: "imdb", label: "IMDb" },
  { value: "simkl", label: "SIMKL" },
  { value: "tmdb", label: "TMDB" },
] as const;
export type DiscordLinkSite = (typeof DISCORD_LINK_SITES)[number]["value"];

export function discordLinkSite(value: unknown) {
  return DISCORD_LINK_SITES.find((site) => site.value === value) ?? DISCORD_LINK_SITES[0];
}

export type DiscordTitleProfile = {
  /** Meta id of the title ("tt0903747", "kitsu:1", "tmdb:tv:1396"). */
  id: string;
  /** Every meta id of the same title, so an anime matches its IMDb and Kitsu ids. */
  ids: string[];
  name: string;
  poster?: string;
  year?: string;
  type?: DiscordTitleKind;
  /** Never show this title on the card. */
  hidden: boolean;
  /** Show the card while the title is paused. */
  showWhenPaused: boolean;
  /** Show the poster. */
  showPoster: boolean;
  /** Put the whole poster in a square frame. Unset follows the global setting. */
  squarePosters?: boolean;
  /** Show the title name. Off keeps "Watching something". */
  showName: boolean;
  /** Show the episode description. */
  showDescription: boolean;
  /** Show the title and episode link buttons. */
  showLinks: boolean;
  /** Show the title link button. Defaults to showLinks. */
  showTitleLink?: boolean;
  /** Show the episode link button. Defaults to showLinks. */
  showEpisodeLink?: boolean;
  /** Show the progress bar. */
  showTimestamp: boolean;
  /** Add the Get Harbor button. */
  showWebsiteButton: boolean;
  /** Add the wishlist line for a browsed title on the watchlist. */
  showWishlist: boolean;
  /** "app" follows the global card language, else a language code. */
  language: "app" | UiLanguage;
  /** The site the title and episode buttons open. */
  linkSite: DiscordLinkSite;
};

type ProfileDefaults = Omit<DiscordTitleProfile, "id" | "ids" | "name">;

/** What a new profile starts with: the whole card, nothing hidden. */
export const PROFILE_DEFAULTS: ProfileDefaults = {
  hidden: false,
  showWhenPaused: true,
  showPoster: true,
  showName: true,
  showDescription: false,
  showLinks: true,
  showTitleLink: true,
  showEpisodeLink: true,
  showTimestamp: true,
  showWebsiteButton: true,
  showWishlist: false,
  language: "app",
  linkSite: "harbor",
};

/** Compared form of a title: ignore case and repeated spaces. */
export function titleKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** An id without its season:episode suffix.
 * "tt0903747:1:2" becomes "tt0903747", "kitsu:1:2" becomes "kitsu:1", TMDB ids stay whole. */
export function baseId(id: string | undefined): string {
  if (!id) return "";
  const value = id.trim();
  if (/^tt\d+/.test(value)) return value.split(":")[0];
  if (/^(kitsu|mal|anilist|anidb):\d+/.test(value)) return value.split(":").slice(0, 2).join(":");
  return value;
}

/** Every id the profile answers to, in a compared form. */
function profileIds(profile: DiscordTitleProfile): string[] {
  const out = new Set<string>();
  const primary = baseId(profile.id);
  if (primary) out.add(primary);
  for (const id of profile.ids ?? []) {
    const key = baseId(id);
    if (key) out.add(key);
  }
  return [...out];
}

/** The catalogue an id belongs to, so two ids can be told apart only within one of them. */
function idScheme(id: string): string {
  return id.startsWith("tt") ? "tt" : id.split(":")[0];
}

const POSTER_FOLDERS = new Set([
  "poster",
  "posters",
  "img",
  "image",
  "images",
  "small",
  "medium",
  "large",
  "original",
  "w300",
  "w500",
  "w780",
]);

/**
 * The part of a poster URL that names the artwork, not its size. Two sizes of the same
 * poster give the same key, so a localized title still finds its own entry.
 */
export function posterKey(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const path = url.split(/[?#]/)[0];
  const parts = path.split("/").filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const segment = parts[i].replace(/\.[a-z0-9]+$/i, "");
    if (segment.length < 6 || POSTER_FOLDERS.has(segment.toLowerCase())) continue;
    return segment.toLowerCase();
  }
  return undefined;
}

/** An IMDb id inside an image URL, so a poster names its own title. */
function imdbIdInUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const match = /(tt\d{6,})/.exec(url);
  return match ? match[1] : undefined;
}

/**
 * The profile for a title: by meta id first, then by the IMDb id inside the poster,
 * then by its exact name. The poster check catches a localized title whose id differs.
 * A close name is not enough: a profile can reveal what the global settings hide.
 */
export function profileFor(
  profiles: readonly DiscordTitleProfile[],
  id: string | undefined,
  name: string | undefined,
  image?: string,
): DiscordTitleProfile | null {
  if (profiles.length === 0) return null;
  const wantId = baseId(id);
  if (wantId) {
    for (const profile of profiles) {
      if (profileIds(profile).includes(wantId)) return profile;
    }
  }
  const imageId = baseId(imdbIdInUrl(image));
  if (imageId) {
    for (const profile of profiles) {
      if (profileIds(profile).includes(imageId)) return profile;
    }
  }
  const key = posterKey(image);
  if (key) {
    for (const profile of profiles) {
      if (profile.poster && posterKey(profile.poster) === key) return profile;
    }
  }
  if (!name) return null;
  const wantName = titleKey(name);
  if (!wantName) return null;
  const wantScheme = wantId ? idScheme(wantId) : "";
  return (
    profiles.find(
      (profile) =>
        titleKey(profile.name) === wantName &&
        // Two titles can share a name; their ids from one catalogue say they differ.
        !profileIds(profile).some((known) => idScheme(known) === wantScheme),
    ) ?? null
  );
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function kindOf(value: unknown): DiscordTitleKind | undefined {
  return value === "movie" || value === "series" || value === "anime" ? value : undefined;
}

/** Keeps only usable profiles, so a hand-edited settings file cannot break the card. */
export function sanitizeTitleProfiles(value: unknown): DiscordTitleProfile[] {
  if (!Array.isArray(value)) return [];
  const out: DiscordTitleProfile[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const id = text(entry.id);
    const name = text(entry.name);
    if (!id && !name) continue;
    const key = id ? baseId(id) : `name:${titleKey(name ?? "")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const ids: string[] = [];
    const push = (candidate?: string) => {
      const base = baseId(candidate);
      if (base && !ids.includes(base)) ids.push(base);
    };
    push(id);
    if (Array.isArray(entry.ids)) {
      for (const alias of entry.ids) if (typeof alias === "string") push(alias);
    }
    const profile: DiscordTitleProfile = {
      id: id ?? `name:${titleKey(name ?? "")}`,
      ids,
      name: name ?? id ?? "",
      hidden: entry.hidden === true,
      showWhenPaused: entry.showWhenPaused !== false,
      showPoster: entry.showPoster !== false,
      showName: entry.showName !== false,
      showDescription: entry.showDescription === true,
      showLinks: entry.showLinks !== false,
      showTitleLink:
        typeof entry.showTitleLink === "boolean" ? entry.showTitleLink : entry.showLinks !== false,
      showEpisodeLink:
        typeof entry.showEpisodeLink === "boolean"
          ? entry.showEpisodeLink
          : entry.showLinks !== false,
      showTimestamp: entry.showTimestamp !== false,
      showWebsiteButton: entry.showWebsiteButton !== false,
      showWishlist: entry.showWishlist === true,
      language: /^[a-z]{2,3}$/.test(String(entry.language))
        ? (entry.language as UiLanguage)
        : "app",
      linkSite: discordLinkSite(entry.linkSite).value,
    };
    if (typeof entry.squarePosters === "boolean") profile.squarePosters = entry.squarePosters;
    const poster = text(entry.poster);
    if (poster) profile.poster = poster;
    const year = text(entry.year);
    if (year) profile.year = year;
    const type = kindOf(entry.type);
    if (type) profile.type = type;
    out.push(profile);
  }
  return out;
}
