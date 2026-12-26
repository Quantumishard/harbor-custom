import type { DubSub, ParsedStream } from "@/lib/streams/types";

export type { DubSub };

const JA = ["japanese", "jpn", "jp", "ja"];
const EN = ["english", "eng", "en"];

function isBadge(value: unknown): value is DubSub {
  return value === "sub" || value === "dub" || value === "dual";
}

function languageList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((l): l is string => typeof l === "string" && !!l) : [];
}

export function streamDubSub(languages: string[] | undefined, isAnime: boolean): DubSub | null {
  if (!isAnime || !languages || languages.length === 0) return null;
  const langs = languageList(languages).map((l) => l.toLowerCase());
  const has = (set: string[]) => langs.some((l) => set.includes(l));
  const hasEn = has(EN);
  const hasJa = has(JA);
  if (hasEn && hasJa) return "dual";
  if (hasEn) return "dub";
  if (hasJa) return "sub";
  return null;
}

/**
 * What the source says of itself where it was read. The pipeline reads anime only and decides
 * that by the ids of the streams, so a reading is shown whatever the page is taken for: an anime
 * opened from Cinemeta has a tt… id. A source that was never read goes by its languages, where
 * the page is an anime's.
 */
export function sourceDubSub(
  stream: Pick<ParsedStream, "audioLanguages"> & Pick<Partial<ParsedStream>, "dubSub">,
  isAnime: boolean,
): DubSub | null {
  if (stream.dubSub === null || isBadge(stream.dubSub)) return stream.dubSub;
  return streamDubSub(stream.audioLanguages, isAnime);
}

/**
 * The languages to show as flags: on an anime source that was read, those it says are spoken, so
 * that flags and mark agree; elsewhere the languages it came with, as before.
 */
export function soundOf(
  stream: Pick<ParsedStream, "audioLanguages"> & Pick<Partial<ParsedStream>, "soundLanguages">,
): string[] {
  const languages = Array.isArray(stream.soundLanguages)
    ? stream.soundLanguages
    : stream.audioLanguages;
  return languageList(languages).filter((l) => l.toLowerCase() !== "unknown");
}

/**
 * "POR" for a Portuguese dub, as release names write it. An English dub shows just the mark. A
 * dub whose language the source does not name shows "?", so that it is not taken for English.
 */
function dubbedIn(kind: DubSub, languages: string[] | undefined): string {
  if (!languages) return "";
  const dubs = languageList(languages).filter((l) => l !== "Japanese");
  if (dubs.length === 0) return kind === "dub" ? "?" : "";
  if (dubs.includes("English")) return "";
  return dubs[0] === "Spanish (Latin America)" ? "LAT" : dubs[0].slice(0, 3).toUpperCase();
}

const STYLE: Record<DubSub, string> = {
  sub: "bg-canvas/70 text-ink-subtle ring-1 ring-edge-soft",
  dub: "bg-accent/15 text-accent ring-1 ring-accent/35",
  dual: "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30",
};

const LABEL: Record<DubSub, string> = { sub: "SUB", dub: "DUB", dual: "DUAL" };

export function DubSubPill({
  kind,
  size = "sm",
  languages,
}: {
  kind: DubSub;
  size?: "sm" | "md";
  /**
   * Where no flags are shown: the languages the source says are spoken, to name a dub. Left out
   * for a source that was never read.
   */
  languages?: string[];
}) {
  if (!isBadge(kind)) return null;
  const language = dubbedIn(kind, languages);
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded font-bold uppercase tracking-[0.08em] ${STYLE[kind]} ${
        size === "md" ? "px-1.5 py-0.5 text-[10px]" : "px-1 py-px text-[9px]"
      }`}
    >
      {LABEL[kind]}
      {language && ` · ${language}`}
    </span>
  );
}
