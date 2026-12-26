import { loadStoredSettings } from "@/lib/settings/load";
import { normalizeLang } from "@/lib/subtitles/language";

const NO_LANGS: string[] = [];
let lastNames: readonly string[] = NO_LANGS;
let lastPriority: (string | null)[] | null = null;

export function imageLangPriority(): (string | null)[] {
  const names = loadStoredSettings().tmdbImageLangs ?? NO_LANGS;
  if (lastPriority && names === lastNames) return lastPriority;
  const out: (string | null)[] = [];
  for (const name of names) {
    if (/^original$/i.test(name.trim())) {
      if (!out.includes(null)) out.push(null);
      continue;
    }
    const code = normalizeLang(name);
    if (code && !out.includes(code)) out.push(code);
  }
  lastNames = names;
  lastPriority = out.length ? out : ["en", null];
  return lastPriority;
}

function effectiveOrder(originalLang?: string | null): (string | null)[] {
  const orig = originalLang ? normalizeLang(originalLang) || originalLang : null;
  const order: (string | null)[] = [];
  const add = (c: string | null) => {
    if (!order.includes(c)) order.push(c);
  };
  for (const c of imageLangPriority()) {
    if (c === null) {
      if (orig) add(orig);
      add(null);
    } else add(c);
  }
  if (orig) add(orig);
  add(null);
  return order;
}

export function imageLangParam(originalLang?: string | null): string {
  return effectiveOrder(originalLang)
    .map((c) => c ?? "null")
    .join(",");
}

// Resolve the preferences once per result set, including the original
// language fallback. The next selection will read any settings changes.
export function imageLangRanker(originalLang?: string | null) {
  const order = effectiveOrder(originalLang);
  return (iso: string | null | undefined) => {
    const idx = order.indexOf(iso ?? null);
    return idx === -1 ? -1 : order.length - idx;
  };
}

type ImageCandidate = { file_path?: string; iso_639_1?: string | null; vote_average?: number };

export function preferredImagePath(
  entries: readonly ImageCandidate[] | undefined,
  originalLang?: string | null,
) {
  if (!entries?.length) return undefined;
  const rank = imageLangRanker(originalLang);
  let best = entries[0];
  let highest = rank(best.iso_639_1);
  for (let i = 1; i < entries.length; i++) {
    const candidate = entries[i];
    const value = rank(candidate.iso_639_1);
    if (
      value > highest ||
      (value === highest && (candidate.vote_average ?? 0) > (best.vote_average ?? 0))
    ) {
      best = candidate;
      highest = value;
    }
  }
  return best.file_path;
}

export function imageRequestLang(): string {
  for (const c of imageLangPriority()) if (c) return c;
  return "";
}

export function pickedImageLangs(): string[] {
  return imageLangPriority().filter((c): c is string => c !== null);
}

export function shouldLocalizePosters(): boolean {
  if (imageLangPriority()[0] === null) return true;
  const top = imageRequestLang();
  if (!!top && top !== "en") return true;
  // Posters should also follow the metadata language (search returns the original-language
  // poster when the requested translation has none), falling back to English downstream.
  const meta = loadStoredSettings().tmdbLanguage;
  const base = (meta ?? "").split("-")[0]?.toLowerCase() ?? "";
  return base !== "" && base !== "en";
}
