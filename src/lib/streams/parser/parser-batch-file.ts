import type { Stream } from "../types";
import { parseEpisodeSpan } from "@/lib/episode-span";
import { isPlayableVideoPath } from "@/lib/media-file";

// Other add-ons label their lines with a picture ("📄 file.mkv"); their first line is
// often the show's name and not a torrent's.
const LABELLED_RX = /^\p{Extended_Pictographic}/u;
// "S03E05" and "3x05". Two digits at most before the "x", or "720x480" is an episode.
const EPISODE_CODE_RX = /(?:^|[^a-z0-9])(?:s(\d{1,3})[ ._-]*e(\d{1,4})|(\d{1,2})x(\d{1,3}))/gi;
// "- 52", "– 52", "_-_52_", "- 52v2", "- 52V2", and "- 1-12" that starts a range. A year after
// the dash is not an episode.
const DASH_EPISODE_RX = /[\s_][-–][\s_](?!(?:19|20)\d\d)(\d{1,4})(?:v\d)?(?=$|[\s_[(.]|[-–~])/gi;
// "E05", "E.05", "Ep 5", "Ep. 5", "Ep_05", "Episode 5". A lone "e" touches its number or its
// dot: before a space it is the Italian and Portuguese "and" ("Stagione 1 e 2").
const WORD_EPISODE_RX = /(?:^|[^a-z0-9])(?:(?:episode|ep)(?:\.\s?|[ _])?|e(?:\.\s?)?)(\d{1,4})/gi;
// "[05]", "[05v2]", "[05V2]": Chinese groups write the episode in brackets of its own.
const BRACKET_EPISODE_RX = /\[(?!(?:19|20)\d\d\])(\d{1,4})(?:v\d)?\]/gi;
// "OVA", "OVA 2", "OVA - 04", "OAD", the French "OAV". Not "OVAs", "OVA's", "OVA Collection" or
// "OVA.Collections", or an OVA that comes with more ("+ OVA", "(with OVA)", "TV, OVA, Movies",
// "OVA & Movie", "OVA [1080p] + Movie", "[OVA included]", "+ 2 OAV"), or the kind tag a tracker
// gives a torrent of every OVA ("[OVA] [2 из 2]"). French, Italian, Spanish, German and
// Portuguese names join one in their own words ("Saison 1 et OAV", "avec OAV", "OAV e Film",
// "OVA 1 y 2", "und OVA") and can name them all ("Les OAV", "des OAV", "gli OAV"). Torrentio
// makes a run of commas and spaces one space, so "TV, OVA, Movies" and "OVA 1, 2" come as
// "TV OVA Movies" and "OVA 1 2"; other add-ons keep the commas. A word for all of them after it
// is no single one either: "OAV Intégrale", "(OAV) - Intégral", "OAV Series", "OVA Box Set",
// "OVA Completa".
const OVA_RX =
  /(?:^|[^a-z0-9])(?:ova|oad|oav)(?:(?:\s[-–]\s|[ ._-])?(\d{1,2}))?(?![\da-z'’]|[\s._–()-]+(?:collection|int[eé]gral|series|box[\s._-]?set|complet[ae]?|batch))/gi;
// A season joined before an OVA brings it along: "S01 + Matsuri OAV".
const SEASON_ADDED_RX = /\bs\d{1,2}\s*[+&]/i;
// Two seasons by their codes: "S01,S02,OAV", "OAV (S1 + S2)". A code with its episode was read
// before this, so "S01E05" never comes here.
const SEASON_CODE_RX = /(?:^|[^a-z0-9])s(\d{1,2})/gi;
// A lone "e" is "and" only after a number or a season's word: "Stagione 1 e OAV",
// "Serie TV e OAV". Elsewhere it can be the Japanese "to":
// "Youkoso Jitsuryoku Shijou Shugi no Kyoushitsu e OVA".
const ADDED_RX =
  /(?:[+&,]|\b(?:and|with|et|avec|con|com|y|und|mit|les|des|gli)|(?<=(?:\d[ªº°]?|\b(?:stagion[ei]|temporadas?|s[eé]rie|tv))\s+)e)[\s[(]*(?:\d+\s*)?$/i;
const ADDED_AFTER_RX =
  /^(?:[\s\])]|\[[^\]]*\]|\([^)]*\))*(?:[+&,]|(?:and|et|und|movies|films|specials)\b|[ey]\s|incl)/i;
const KIND_TAG_RX = /^\[(?:ova|oad|oav)\]/i;
// Torrentio's "TV, OVA" comes as "TV OVA": a kind beside it, unless the OVA has its number.
const TV_BEFORE_RX = /\btv\s*$/i;
// Torrentio's "OVA 1, 2" comes as "OVA 1 2": only the next number up is a second OVA, so
// "OVA 2 10-bit", "OVA 3 16:9" and "OVA 2 60 fps" stay one.
const NEXT_NUMBER_RX = /^\s+(\d{1,2})(?![\d.a-z])/i;
// "01 - 08": the number before a dash's episode starts a range, unless it is a season's or
// a part's ("Season 1 - 12", "Part 1 - 05", "Saison 1 - 05", "Staffel 1 - 05").
const NUMBER_BEFORE_RX =
  /(?:^|[^a-z0-9])((?:season|saison|temporada|stagione|staffel|part|partie|parte|teil|vol|cour|book|movie)[\s_.]*)?(\d{1,4})$/i;
// What makes one episode the first of several: "E01-E12", "- 01 ~ 12", "E01+E02", "1 thru 13",
// the French "1 à 3", "_-_01_-_12_". The last can have a second version: "- 01 - 12v2".
const RANGE_END_RX = /^([\s_]*(?:[-–~+]|to|thru|through|à)[\s_]*)(ep?[ .]?\s*)?(\d{1,4})(?:v\d)?/i;
// After a dash, a bare end stands alone: "- 12 END", "- 12 [1080p]", "- 25+OAD",
// "_-_16-20_[720p]", but not "- 18+".
const ALONE_AFTER_RX = /^[\s_]*(?:$|[[\]()\d]|\+(?=[a-z])|end\b)/i;
// A title can start with a count of time: "- 24 Hours", "- 3 Days Later", "- 24 heures",
// "- 11 PM", "- 24 Jikan". The word is whole: "- 01 - 13 Daybreak Arc" is a range.
const TIME_WORDS = [
  "(?:second|minute|hour|day|night|week|month|year)s?|hrs|mins?|secs?|[ap]m|o['’]clock|jikan",
  "secondes|heures|jours|nuits|semaines|mois|ans|années",
  "segundos|minutos|horas|d[ií]as|noches|noites|semanas|meses|a[ñn]os",
  "sekunden|minuten|stunden|tage|nächte|wochen|monate|jahre",
  "secondi|minuti|ore|giorni|notti|settimane|mesi|anni",
].join("|");
const TIME_AFTER_RX = new RegExp(String.raw`^\s+(?:${TIME_WORDS})\b`, "i");
// "[Batch]", "(Complete)", "(Complete Season)", "12 episodes", "2 épisodes", "3 Folgen" say
// several; "[Complete Subs]" or "[Batch Fix]" don't.
const SEVERAL_RX =
  /[[(](?:batch|complete(?:\s(?:season|series))?)[\])]|\b\d+\s+(?:[eé]pisodes|epis[oó]dios|episodi|folgen)\b/i;
// Two numbers that rise, after the episode a name gives first: "(Episodes 63-70)", "(01-06)",
// "2006-2012". Not a date ("2024-01-15"), sound ("5.1-7.1", "AC3-5") or a size ("720-1080p").
const LATER_RANGE_RX = /(?<![a-z\d.-])(\d{1,4})\s?[-–~]\s?(\d{1,4})(?![a-z\d-])/gi;
// Some sites cut a torrent's name at 64 characters, which can drop its episode. A cut that
// ends in a space comes trimmed, at 63.
const CUT_AT = 64;

// A range's first number is written like its last ("01 - 08"), or is 1 ("1 - 12").
const alike = (start: string, end: string) => start.length === end.length || start === "1";

function rangeFollows(rest: string, written: string, afterCode = false): boolean {
  const m = RANGE_END_RX.exec(rest);
  if (!m || Number(m[3]) <= Number(written)) return false;
  const after = rest.slice(m[0].length);
  // "- 1080p", "- 12th Doctor", "- 10bit".
  if (/^[a-z]/i.test(after)) return false;
  if (m[2] || !/[-–]/.test(m[1])) return true;
  // After "S02E05", " - 17" is the episode counted from the first season.
  if (afterCode) return false;
  if (ALONE_AFTER_RX.test(after)) return true;
  // Before more words: "- 01 - 12 VOSTFR", "- 01 - 12 + OAV". Not "- 05 - 100 Girlfriends" or
  // "- 05 - 12.5".
  return alike(written, m[3]) && /^\s/.test(after) && !TIME_AFTER_RX.test(after);
}

/** Reads the first episode a name gives by a dash, a word, brackets or as an OVA. */
function markerNamesOne(release: string): boolean {
  let first: { at: number; end: number; written: string; dash: boolean } | undefined;
  const take = (m: RegExpExecArray, written: string, dash = false) => {
    if (!first || m.index < first.at) {
      first = { at: m.index, end: m.index + m[0].length, written, dash };
    }
  };
  for (const m of release.matchAll(DASH_EPISODE_RX)) {
    const end = m.index + m[0].length;
    // "- 1-12" counts as the range it starts; "- 5-toubun no Hanayome" names no episode.
    if (/[-–~]/.test(release.charAt(end)) && !rangeFollows(release.slice(end), m[1])) continue;
    take(m, m[1], true);
  }
  for (const m of release.matchAll(WORD_EPISODE_RX)) take(m, m[1]);
  for (const m of release.matchAll(BRACKET_EPISODE_RX)) take(m, m[1]);
  let seasons: number | undefined;
  for (const m of release.matchAll(OVA_RX)) {
    const before = release.slice(0, m.index + 1);
    const after = release.slice(m.index + m[0].length);
    seasons ??= new Set([...release.matchAll(SEASON_CODE_RX)].map((s) => Number(s[1]))).size;
    if (seasons > 1 || ADDED_RX.test(before) || SEASON_ADDED_RX.test(before)) continue;
    if (!m[1] && TV_BEFORE_RX.test(before)) continue;
    const next = m[1] ? NEXT_NUMBER_RX.exec(after) : null;
    if (next && Number(next[1]) === Number(m[1]) + 1) continue;
    if (ADDED_AFTER_RX.test(after)) continue;
    if (!KIND_TAG_RX.test(release.slice(m.index))) take(m, m[1] ?? "0");
  }
  if (!first) return false;
  const episode = Number(first.written);
  const start = first.dash ? NUMBER_BEFORE_RX.exec(release.slice(0, first.at)) : null;
  // Not a sequel's number or the show's own: "Bungou Stray Dogs 5 - 10", "Kaiju No 8 - 12",
  // "Gundam 00 - 05". After a season's or a part's word, one bare digit that is higher is the
  // last season or part: "Season 1 - 3", "Vol. 1 - 6". With a version on it, it is an episode:
  // "Season 1 - 3v2".
  const versioned = /v/i.test(release.slice(first.at, first.end));
  if (
    start &&
    Number(start[2]) > 0 &&
    Number(start[2]) < episode &&
    (start[1] ? first.written.length === 1 && !versioned : alike(start[2], first.written))
  ) {
    return false;
  }
  const rest = release.slice(first.end);
  if (rangeFollows(rest, first.written)) return false;
  for (const m of rest.matchAll(LATER_RANGE_RX)) {
    if (alike(m[1], m[2]) && Number(m[1]) < Number(m[2])) return false;
  }
  return true;
}

function namesOneEpisode(release: string): boolean {
  const span = parseEpisodeSpan(release);
  if (span && span.episodeEnd > span.episode) return false;
  const codes = new Set<string>();
  for (const m of release.matchAll(EPISODE_CODE_RX)) {
    const episode = Number(m[2] ?? m[4]);
    if (rangeFollows(release.slice(m.index + m[0].length), m[2] ?? m[4], true)) return false;
    codes.add(`${Number(m[1] ?? m[3])}:${episode}`);
  }
  // One episode's code outweighs "Complete" or "Batch" in its title.
  if (codes.size > 0) return codes.size === 1;
  if (SEVERAL_RX.test(release)) return false;
  return markerNamesOne(release);
}

// Torrentio writes its lines with runs of commas and spaces made one space.
const oneSpace = (text: string) => text.replace(/[, ]+/g, " ");

/**
 * A file out of a torrent of several episodes: the add-on lists the torrent's name with the
 * file's under it, and the torrent's name gives no single episode. Unlike `seasonPack`, the
 * file is known, so nothing ranks by this.
 */
export function parseFromBatch(stream: Stream, seeders: number | null): boolean {
  // Only a torrent is a batch: one played from peers, or one listed with its seeders.
  if (!stream.infoHash && seeders == null) return false;
  const [release, line] = (stream.title?.trim() || stream.description?.trim() || "")
    .split("\n")
    // Also drops the "\r" of Windows line ends.
    .map((text) => text.trim())
    .filter(Boolean);
  if (!release || LABELLED_RX.test(release)) return false;
  // Torrentio leaves the file line out when the file is within 5% of the torrent's size, or
  // when the file's path holds the torrent's name. Only the second can hide more episodes. We
  // get the file's name without its folders, so a folder named like the torrent is missed.
  const hint = stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName;
  const mayBeCut = release.length === CUT_AT || release.length === CUT_AT - 1;
  // Read only where no file line decides: it costs as much as reading the torrent's name.
  const picked = () =>
    hint && !mayBeCut && oneSpace(hint).includes(oneSpace(release)) && namesOneEpisode(hint)
      ? hint
      : undefined;
  const file = line && isPlayableVideoPath(line) ? line : picked();
  if (!file || LABELLED_RX.test(file)) return false;
  return !namesOneEpisode(release);
}
