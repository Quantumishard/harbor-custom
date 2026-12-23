import { countryCodes } from "./providers/country-qid";

type LocaleKind = "country" | "language";
type Entry = { kind: LocaleKind; iso: string; name: string };
type BrowseMatch = Entry & { mediaType: "movie" | "tv"; label: string };

// Original-language filters use ISO 639-1, independently of Harbor's UI languages.
const languageCodes = `
aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs
ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy
ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv
ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv
mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os
pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw
ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu
`
  .trim()
  .split(/\s+/);

// Intl maps historical codes to present-day regions (e.g. SU to Russia).
// Preserve Harbor's original country IDs for historical film catalogs.
const displayNames: Record<string, string> = {
  AN: "Netherlands Antilles",
  CS: "Serbia and Montenegro",
  SU: "Soviet Union",
  XC: "Czechoslovakia",
  XG: "East Germany",
  YU: "Yugoslavia",
  HK: "Hong Kong",
  MO: "Macao",
  PS: "Palestine",
  tw: "Twi",
  na: "Nauruan",
  bh: "Bihari",
};

const aliases: Record<string, string[]> = {
  SU: ["USSR"],
  US: ["USA", "the United States", "U.S.A.", "United States of America"],
  GB: ["UK", "the United Kingdom", "U.K.", "Great Britain", "Britain"],
  KR: ["Korea", "Republic of Korea", "Korea, Republic of"],
  TR: ["Turkey", "Türkiye"],
  CZ: ["Czech Republic"],
  HK: ["Hong Kong SAR China"],
  MO: ["Macau"],
  TW: ["Taiwan"],
  PS: ["Palestine"],
  RU: ["Russian Federation"],
  VN: ["Viet Nam"],
  IR: ["Iran, Islamic Republic of"],
  CI: ["Ivory Coast"],
  CD: ["Democratic Republic of the Congo", "DR Congo"],
  CG: ["Republic of the Congo"],
  AE: ["UAE"],
  NZ: ["Aotearoa"],
  DE: ["Deutschland"],
  JP: ["日本"],
  ES: ["España"],
  IT: ["Italia"],
  BR: ["Brasil"],
  zh: ["Mandarin", "Mandarin Chinese"],
  fa: ["Farsi"],
  bn: ["Bangla", "Bengali"],
  tl: ["Filipino", "Tagalog"],
  el: ["Modern Greek"],
  my: ["Burmese"],
};

function key(text: string) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[.'’]/g, "")
    .replace(/[\s-]+/g, " ")
    .trim();
}

function buildIndex() {
  const countries = new Map<string, Entry>();
  const spoken = new Map<string, Entry>();
  const codes = new Map<string, Entry>();
  const regions = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
  const languages = new Intl.DisplayNames("en", { type: "language", fallback: "none" });
  for (const iso of [...countryCodes, ...languageCodes]) {
    const country = iso === iso.toUpperCase();
    if (iso === "DD" || iso === "PC") continue;
    const names = country ? countries : spoken;
    const name = displayNames[iso] ?? (country ? regions : languages).of(iso);
    if (!name) continue;
    const entry: Entry = { kind: country ? "country" : "language", name, iso };
    names.set(key(name), entry);
    codes.set(iso, entry);
    for (const alias of aliases[iso] ?? []) names.set(key(alias), entry);
    if (!country) {
      const native = new Intl.DisplayNames(iso, { type: "language", fallback: "none" }).of(iso);
      if (native && !names.has(key(native))) names.set(key(native), entry);
    }
  }
  return { countries, spoken, codes };
}

let index: ReturnType<typeof buildIndex> | undefined;

// Resolve locally so the shortcut is available before remote title results arrive.
export function searchLocale(query: string): BrowseMatch | null {
  const text = query.trim();
  if (!text) return null;
  const explicit = /^(country|language)\s*:\s*(.+)$/i.exec(text);
  const kind = explicit?.[1].toLowerCase();
  const phrase = /^(movies|films|shows|series)\s+(from|in)\s+(.+)$/i.exec(text);
  const suffix = /^(.+?)\s+(movies|films|shows|series)$/i.exec(text);
  const value = key(explicit?.[2] ?? phrase?.[3] ?? suffix?.[1] ?? text);
  if (!value) return null;
  index ??= buildIndex();
  // Bare two-letter codes overlap common titles and words ("It", "Up", "In").
  const entry = /^(US|U\.S\.?)$/.test(text)
    ? index.codes.get("US")
    : kind && /^[a-z]{2}$/.test(value)
      ? index.codes.get(kind === "country" ? value.toUpperCase() : value)
      : kind === "language"
        ? index.spoken.get(value)
        : kind === "country"
          ? index.countries.get(value)
          : (index.countries.get(value) ?? index.spoken.get(value));
  if (!entry || (kind && entry.kind !== kind)) return null;
  if (phrase?.[2].toLowerCase() === "from" && entry.kind !== "country") return null;
  const tv = /^(shows|series)$/i.test(phrase?.[1] ?? suffix?.[2] ?? "");
  if (entry.kind === "language") {
    return { ...entry, mediaType: "tv", label: `Movies and series in ${entry.name}` };
  }
  const article = ["US", "GB", "NL", "PH", "AE", "SU"].includes(entry.iso) ? "the " : "";
  return {
    ...entry,
    mediaType: tv ? "tv" : "movie",
    label: `${tv ? "Series" : "Movies"} from ${article}${entry.name}`,
  };
}
