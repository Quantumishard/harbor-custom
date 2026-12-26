import { addonConfigurationKey } from "@/lib/addon-configuration-key";
import { addonBaseUrl } from "@/lib/addon-url";
import { storedAdultFilter } from "@/lib/settings/adult-filter";
import type { Addon } from "@/lib/addons";
import { readSettingsMirror } from "@/lib/metadata-policy";
import { curatedById } from "./curated";

const SUBSTRING_TERMS = [
  "porn",
  "pornhub",
  "pornography",
  "porno",
  "porntv",
  "xhamster",
  "xnxx",
  "xvideos",
  "redtube",
  "youporn",
  "spankbang",
  "brazzers",
  "naughtyamerica",
  "bangbros",
  "realitykings",
  "evilangel",
  "digitalplayground",
  "fakehub",
  "playboy",
  "penthouse",
  "hustler",
  "rule34",
  "rule35",
  "hentai",
  "ahegao",
  "doujin",
  "doujinshi",
  "ecchi",
  "futanari",
  "futa",
  "yiff",
  "lewd",
  "smut",
  "fapping",
  "milf",
  "gilf",
  "dilf",
  "shemale",
  "ladyboy",
  "tranny",
  "femdom",
  "dominatrix",
  "bondage",
  "bdsm",
  "fetish",
  "fetlife",
  "kink",
  "kinky",
  "raunchy",
  "vulgar",
  "obscene",
  "softcore",
  "hardcore",
  "uncensored",
  "explicit",
  "chaturbate",
  "myfreecams",
  "stripchat",
  "bongacams",
  "livejasmin",
  "camsoda",
  "flirt4free",
  "camgirl",
  "camgirls",
  "camboy",
  "camboys",
  "camshow",
  "camshows",
  "webcamshow",
  "webcamshows",
  "onlyfans",
  "fansly",
  "manyvids",
  "clips4sale",
  "iwantclips",
  "modelhub",
  "incall",
  "outcall",
  "blowjob",
  "handjob",
  "footjob",
  "cumshot",
  "creampie",
  "cumming",
  "ejaculation",
  "ejaculate",
  "stripper",
  "stripping",
  "striptease",
  "lapdance",
  "lustful",
  "horny",
  "javhd",
  "thicc",
  "boobs",
  "boobies",
  "titties",
  "nipples",
  "asshole",
  "buttplug",
  "dildo",
  "vibrator",
  "deepthroat",
  "gangbang",
  "threesome",
  "foursome",
  "orgy",
  "orgies",
  "rimjob",
  "scat",
  "watersports",
  "incest",
  "stepmom",
  "stepsis",
  "stepbro",
  "barelylegal",
  "teenporn",
  "milfporn",
  "amateurporn",
];

const WORD_TERMS = [
  "xxx",
  "nsfw",
  "sex",
  "sexy",
  "sexual",
  "erotic",
  "erotica",
  "nude",
  "nudes",
  "nudity",
  "naked",
  "topless",
  "ass",
  "anal",
  "anus",
  "tit",
  "tits",
  "boob",
  "cum",
  "cums",
  "jizz",
  "fuck",
  "fucker",
  "fucking",
  "fucked",
  "pussy",
  "pussies",
  "vagina",
  "vulva",
  "clit",
  "clitoris",
  "dick",
  "cock",
  "cocks",
  "penis",
  "balls",
  "fap",
  "wank",
  "jerk",
  "jerkoff",
  "stroke",
  "edging",
  "milf",
  "horny",
  "kinky",
  "lewd",
  "smut",
  "jav",
  "escort",
  "escorts",
  "slut",
  "sluts",
  "whore",
  "whores",
  "bitch",
  "bitches",
];

const LEET_MAP: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "8": "b",
  "@": "a",
  $: "s",
  "!": "i",
};

// Anime and add-on catalogs pass every title through here. Fold accents
// and leetspeak once, without allocating two arrays of characters per field.
const LEET_RX = /[0134578@$!]/g;
const leetLetter = (ch: string) => LEET_MAP[ch];
function searchText(fields: Array<string | null | undefined>) {
  let normalized = "",
    tokens = "";
  for (const field of fields) {
    if (!field) continue;
    const folded = field
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[\u0300-\u036f]/g, "")
      .replace(LEET_RX, leetLetter);
    normalized += " " + folded.replace(/[^a-z]+/g, "");
    tokens += " " + folded.replace(/[^a-z0-9]+/g, " ");
  }
  return { normalized, tokens };
}

const SUBSTRING_RX = new RegExp(
  SUBSTRING_TERMS.map((term) => term.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&")).join("|"),
);
const WORD_TERMS_RX = new RegExp(`(?:^| )(?:${WORD_TERMS.join("|")})(?:$| )`, "i");

export function isAdultText(...fields: Array<string | undefined | null>): boolean {
  const { normalized, tokens } = searchText(fields);
  return SUBSTRING_RX.test(normalized) || WORD_TERMS_RX.test(tokens);
}

let activeHideAdult: boolean | undefined;

export function setActiveAdultFilter(hidden: boolean): void {
  activeHideAdult = hidden;
}

export function adultContentHidden(): boolean {
  if (activeHideAdult !== undefined) return activeHideAdult;
  try {
    return storedAdultFilter(readSettingsMirror());
  } catch {
    return true;
  }
}

export function isAdultCategory(value: string | undefined): boolean {
  return (
    typeof value === "string" &&
    /^(?:adult|adult[-_ ]content|nsfw|xxx|hentai|erotica|18\+)$/i.test(value.trim())
  );
}

export function isAdultCatalog(catalog: { type?: string; id?: string; name?: string }): boolean {
  return [catalog.type, catalog.id, catalog.name].some(isAdultCategory);
}

const COMMUNITY_KEY = "harbor.community-adult.v1";
const communityAdult = new Set<string>();
try {
  const keys: unknown = JSON.parse(localStorage.getItem(COMMUNITY_KEY) ?? "[]");
  if (Array.isArray(keys)) {
    for (const key of keys) if (typeof key === "string") communityAdult.add(key);
  }
} catch {
  // Storage may be unavailable in a secondary window.
}

function installationKey(url: string): string | undefined {
  try {
    return addonConfigurationKey(addonBaseUrl(url));
  } catch {
    return undefined;
  }
}

export function rememberAdultInstallations(urls: string[]): void {
  const before = communityAdult.size;
  for (const url of urls) {
    const key = installationKey(url);
    if (key) communityAdult.add(key);
  }
  if (before === communityAdult.size) return;
  try {
    // Configured URLs can contain credentials. Only persist their configuration keys.
    localStorage.setItem(COMMUNITY_KEY, JSON.stringify([...communityAdult]));
  } catch {
    // Keep the in-memory classification when storage is full.
  }
}

export function isAdultTransport(url: string): boolean {
  return communityAdult.size > 0 && communityAdult.has(installationKey(url) ?? "");
}

export function isAdultManifest(manifest?: Addon["manifest"] | null, fallbackId = ""): boolean {
  const id = typeof manifest?.id === "string" ? manifest.id : fallbackId;
  const name = typeof manifest?.name === "string" ? manifest.name : undefined;
  return (
    manifest?.adult === true ||
    manifest?.behaviorHints?.adult === true ||
    curatedById(id)?.nsfw === true ||
    (Array.isArray(manifest?.types) &&
      manifest.types.length > 0 &&
      manifest.types.every(isAdultCategory)) ||
    isAdultText(id, name) ||
    id.split(".").some(isAdultCategory) ||
    isAdultCategory(name)
  );
}

type Installation = {
  manifest?: Addon["manifest"] | null;
  id?: string;
  transportUrl?: string;
};

export function isAdultInstallation(addon: Installation): boolean {
  return (
    (!!addon.transportUrl && isAdultTransport(addon.transportUrl)) ||
    isAdultManifest(addon.manifest, addon.id)
  );
}

export function filterAdultAddons<T extends Installation>(
  addons: T[],
  hideAdult = adultContentHidden(),
): T[] {
  return hideAdult ? addons.filter((addon) => !isAdultInstallation(addon)) : addons;
}

export function adultMetaVisible(meta: { adult?: boolean } | null | undefined): boolean {
  return meta?.adult !== true || !adultContentHidden();
}

const ADULT_ANIME_GENRES = new Set(["hentai", "erotica"]);

export function isAdultAnime(meta: { name?: string; genres?: string[] }): boolean {
  if (meta.genres?.some((g) => ADULT_ANIME_GENRES.has(g.toLowerCase()))) return true;
  return isAdultText(meta.name);
}

export function debugMatchAdult(...fields: Array<string | undefined | null>): string | null {
  const { normalized, tokens } = searchText(fields);
  for (const term of SUBSTRING_TERMS) {
    if (normalized.includes(term)) return `substring:${term}`;
  }
  if (tokens.length > 0) {
    for (const term of WORD_TERMS) {
      const rx = new RegExp(`(?:^| )${term}(?:$| )`, "i");
      if (rx.test(tokens)) return `word:${term}`;
    }
  }
  return null;
}
