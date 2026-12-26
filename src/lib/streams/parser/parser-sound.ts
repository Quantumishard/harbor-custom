import type { DubSub, Stream } from "../types";
import { isPlayableVideoPath } from "@/lib/media-file";
import { FLAG_RX, FLAG_TO_LANGUAGE, LANG_TOKENS } from "./parser-language";

// The language words of release names, longest first. VOSTFR says French subtitles, not sound.
const WORDS: Record<string, string> = { ...LANG_TOKENS, TRUEFRENCH: "French", VF: "French" };
const WORD = Object.keys(WORDS)
  .filter((word) => word !== "VOSTFR")
  .sort((a, b) => b.length - a.length)
  .join("|");
// Two letters name a language only where a release plainly uses them so: "[JA]", "JP-Dub", "PLSUB".
const CODES: Record<string, string> = {
  EN: "English",
  JA: "Japanese",
  JP: "Japanese",
  ES: "Spanish",
  FR: "French",
  DE: "German",
  IT: "Italian",
  PT: "Portuguese",
  RU: "Russian",
  KO: "Korean",
  ZH: "Chinese",
  PL: "Polish",
  NL: "Dutch",
  TR: "Turkish",
  HI: "Hindi",
  AR: "Arabic",
};
const CODE = Object.keys(CODES).join("|");
const COUNTRY = String.raw`(?:[a-z]{2}|419)`;
// "EN-US", "ES-419", "POR-BR": a language and its country, where "ENG-JP" is two languages.
const ITEM = String.raw`(?:(?:${WORD})(?:-(?!(?:${CODE})(?![a-z]))${COUNTRY})?|(?:${CODE})(?:-${COUNTRY})?)`;
// Words that name a dubbed sound are never a language of subtitles: "[Multi-Sub][Dublado]",
// "[ENG-SUB] [JAP-DUB]".
const SUB_ITEM = String.raw`(?!(?:DUBLADO|VFF|VFQ)(?![a-z]))${ITEM}(?![ .-]?dub)`;
const SUB = String.raw`sub(?:s|bed|titles?|titled|french)?`;
const OTHER_SUB_WORDS = String.raw`subtitulad[oa]s?|subt[ií]tulos|legendad[oa]s?|legendas?|napisy|vost(?:fr|a)?`;
const LANGUAGES = String.raw`lang(?:uage)?s?`;
// Between "Dual" or "Multi" and the subtitles they count: "Multi-Subs", "Dual Language Subs".
const COUNT_GAP = String.raw`[ .-]?(?:${LANGUAGES}[ .-])?`;
// "multi" before "VOSTFR" is the sound: "MULTi.VOSTFR+FRENCH". "Dual Subs" is two of subtitles.
const SUBTITLED = String.raw`(?:(?:multi(?:ple)?${COUNT_GAP}|dual${COUNT_GAP}|soft|hard|fan|[em])?${SUB}|${OTHER_SUB_WORDS})(?![a-z])`;
// "ESub" and "MSubs" name their own languages, English and many: "Hindi ESub" speaks Hindi.
const SUBTITLED_AFTER_LANGUAGE = String.raw`(?:(?:soft|hard|fan|dual${COUNT_GAP})?${SUB}|${OTHER_SUB_WORDS})(?![a-z])`;
// "Subs", "Multi-Subs", "ESub", "KORSUB", "PLSUB", "Legendado", "Napisy". Not "Subaru".
const SUB_WORD_RX = new RegExp(
  String.raw`(?:(?<![a-z])|(?<=${ITEM}))(?:${SUBTITLED})(?![a-z])`,
  "i",
);
// The signs between a word of subtitles and the languages after it: "Subs: GER", "Sub (Rus".
const SUBS_GAP = String.raw`[\s:.()[\]-]*`;
// Subtitles in many languages, with none of them named after it: "Multi-Subs", "MSubs", the
// add-on's "Multi Subs". Not "Multi-Subs: GER".
const MANY_SUBS_RX = new RegExp(
  String.raw`(?<![a-z])(?:multi(?:ple)?${COUNT_GAP}|m)${SUB}(?![a-z])(?!${SUBS_GAP}${SUB_ITEM}(?![a-z]))`,
  "gi",
);
// A fansub group: "[SubsPlease]", "[PuyaSubs!]".
const SUB_GROUP_RX = /^\[[^\]]*sub[^\]]*\]/im;
const SAYS_NO_SUBS_RX = /\bno[ .-]?subs?\b|\[raw\]/i;
const NO_SUBS_RX = new RegExp(SAYS_NO_SUBS_RX.source, "gi");
// "RUS(ext)": a sound in a file of its own beside the video, which the video does not play.
const EXTERNAL_RX = new RegExp(String.raw`(?<![a-z])${ITEM}\s*\(ext\)`, "gi");
const listOf = (item: string) => String.raw`${item}(?:[\s,.+&/|()[\]-]{1,4}${item}(?![a-z]))*`;
const LIST = listOf(ITEM);
// "Sub (Rus Eng)", "Multiple Subtitle] [ENG][POR-BR]", "multisubs:eng fre": the languages after it.
const SUBS_AFTER_RX = new RegExp(
  String.raw`(?:${SUBTITLED})${SUBS_GAP}${listOf(SUB_ITEM)}(?![a-z])`,
  "gi",
);
// "Eng Sub", "English Subtitles", "PT-BR Legendado": the language before it. Not where a dub of
// no other language follows: "English Sub & Dub" is an English dub, where "Eng Sub / Dublado"
// and "Eng Sub - Dub Ita" dub into another.
const SUBS_BEFORE_RX = new RegExp(
  String.raw`(?<![a-z])${SUB_ITEM}[ .-]?(?:${SUBTITLED_AFTER_LANGUAGE})(?![a-z])(?!\s*(?:[-&+/]|and)\s*dub(?:bed|s)?(?![a-z])(?!${SUBS_GAP}(?:in\s+)?${ITEM}(?![a-z])))`,
  "gi",
);
// "EngDub", "English Dub", "JP-Dub": a dub in that language. A Japanese one is an anime's own sound.
const DUBBED_IN_RX = new RegExp(String.raw`(?<![a-z])(${ITEM})[ .-]?dub(?:bed|s)?(?![a-z])`, "gi");
const DUB_RX = /(?<!\bno[ .-]?)\b(?:dub(?:bed|bing|s|lado)?|doblado|lektor|[mda]vo)\b/i;
// Two of those words say the dub's language where the name gives none but Japanese. Of an
// add-on's flags, only the kinds of that language count then: "Doblado" beside 🇲🇽 is Latino.
const DUB_WORD_RX = /(?<!\bno[ .-]?)\b(doblado|lektor)\b/i;
const DUB_WORDS: Record<string, string[]> = {
  doblado: ["Spanish", "Spanish (Latin America)"],
  lektor: ["Polish"],
};
// The sound of Russian trackers: "| D P A", "| D |" (dub, voice-overs).
const TRACKER_DUB_RX = /\|\s*[DPAL]\d?(?:\s+[DPAL]\d?)*\s*(?=\||$)/m;
// The word after "Dual" or "Multi" that names the sound: "Dual Audio", "MultiLang".
const SOUND = String.raw`audio|dub`;
const SEVERAL_OF = String.raw`[ .-]?(?:${SOUND}|${LANGUAGES})`;
// Before subtitles the two say how many those are: "Dual Subs", "Multi-Language Subs". Not
// before subtitles and a dub, which are both tracks: "Dual Language Sub/Dub".
const NOT_OF_SUBS = String.raw`(?!${COUNT_GAP}sub(?![a-z]*[ ./&+-]+dub))`;
const DUAL_RX = new RegExp(String.raw`\bdual(?:${SEVERAL_OF})?\b${NOT_OF_SUBS}`, "i");
const MULTI_RX = new RegExp(String.raw`\bmulti(?:${SEVERAL_OF})?\b${NOT_OF_SUBS}`, "i");
// Codes that are also words or names count only in capitals: "Chainsaw Man", "Dan Da Dan".
const ALSO_WORDS = new Set([
  "MAN",
  "DAN",
  "FIN",
  "ROM",
  "RON",
  "HUN",
  "TAM",
  "NOR",
  "VIE",
  "CHI",
  "THA",
  "TEL",
  "ARA",
  "CES",
  "POR",
  "FRA",
]);
// FIN closes a season and MAN or HUN can be a group: alone they are no language.
const ALONE_NO_LANGUAGE = new Set(["FIN", "MAN", "HUN"]);
const NAMED_RX = new RegExp(String.raw`(?<![a-z])(${WORD})(?![a-z])`, "gi");
const ONLY_LANGUAGES_RX = new RegExp(String.raw`^\s*${LIST}\s*$`, "i");
const LANGUAGE_BEFORE_RX = new RegExp(String.raw`(?<![a-z])${ITEM}[\s,.+&/|()[\]-]{1,4}$`, "i");
const LANGUAGE_AFTER_RX = new RegExp(String.raw`^[\s,.+&/|()[\]-]{1,4}${ITEM}(?![a-z])`, "i");
// "[ESP][LAT][ENG]" is one list, as "[ESP-LAT-ENG]" is.
const LANGUAGE_BRACKETS_RX = new RegExp(String.raw`\[${LIST}\](?:\s?\[${LIST}\])+`, "gi");
const ITEM_RX = new RegExp(String.raw`(?<![a-z])${ITEM}(?![a-z])`, "gi");
// One group, with one more inside it at most: "[RUS(ext) JAP+Sub]".
const BRACKET_RX = /[[(]((?:[^[\]()]|\([^()]*\))*)[\])]/g;
// Where a release name's own words end: the episode, the season, the year or the resolution.
const ANCHOR_RX =
  /\bS\d{1,2}(?:[ .-]?E\d{1,4})?\b|\b\d{1,2}x\d{2,3}\b|\bE\d{2,4}\b|\bep\d{1,4}\b|\b(?:seasons?|saison|temporadas?|stagione|staffel|episodes?|ep|cap)\b|(?<=\s)#?\d{1,4}(?:v\d)?(?=\s|$)|(?<=\.)\d{1,4}(?:v\d)?(?=\.)|\b(?:19|20)\d{2}\b|\b\d{3,4}p\b|\b4k\b/i;
// Torrentio's line of its own: "Dubbed / Multi Subs / 🇬🇧 / 🇮🇹".
const ADDON_LINE_RX = /^(?:(?:Dubbed|Multi Audio|Dual Audio|Multi Subs|\p{RI}{2})(?: \/ |$))+$/u;
const LABELLED_RX = /^\p{Extended_Pictographic}/u;
// A note or a speech bubble opens a list of subtitles too: AIOStreams writes
// "🌎 Japanese📝 English | Spanish", others "💬 eng,spa".
const LIST_PICTURE = "📝|💬";
const LIST_PICTURE_RX = new RegExp(LIST_PICTURE, "u");
const TITLE_PICTURE_RX = /^(?:🎬|🎞|🎥|📄|📂|📁)/u;
// An add-on's own lists: "🎧 Audio: English | 📄 Subtitles: Arabic, Spanish (- Spanish[LAT])".
// A label can end a word ("Softsubs:"), takes the word that says how many ("Multi-Subs:") and
// can say one or more: "Subtitle(s):".
const LABEL = String.raw`(?:(?:multi|dual)${COUNT_GAP})?(audio|sub(?:s|titles?)?)(?:\(s\))?\s*:`;
// A label of audio right after one of those pictures still opens its own list.
const LIST_LABEL_RX = new RegExp(String.raw`${LABEL}|(?:${LIST_PICTURE})\uFE0F?`, "giu");
// A picture starts another field of an add-on's line: "📝 Subtitles: English · 🗣️ Japanese".
// A flag is none, and neither is a sign that is drawn as text: "Dolby®", "DTS-HD MA™". An older
// sign is a picture by itself ("⭐") or with the selector that makes it one ("⚙️").
const PICTURE_RX = /(?!\p{RI})(?:\p{Emoji_Presentation}|[\u{1F000}-\u{1FAFF}])|\uFE0F/u;
// Another field of the line after a "|": "Audio: Japanese | CC: English, Spanish". Not one
// that names the sound itself: "| Languages: Japanese, English", "| Dub: English", "| Japanese:".
const FIELD_RX = new RegExp(
  String.raw`\|\s*(?!(?:${ITEM}|${LANGUAGES}|dub(?:bed|s)?)(?![a-z]))\p{L}[\p{L}\d ()-]{0,30}:`,
  "iu",
);
// What says the sound after a list of subtitles: "Subs: Eng Dual Audio", "Sub: Spa English Dub".
// "Multi" or "Dual" alone can be how many the subtitles are, so the word after it has to say.
const SOUND_AFTER_SUBS_RX = new RegExp(
  String.raw`\b(?:dual|multi)${SEVERAL_OF}|${DUBBED_IN_RX.source}|${DUB_RX.source}`,
  "i",
);
// Right after the label, many languages are how many the subtitles are: "Subs: Multi-Language".
// Not before the sound's own word: "Subs: Multi-Language Audio".
const MANY_LANGUAGES_RX = new RegExp(
  String.raw`^${SUBS_GAP}(?:dual|multi)[ .-]?${LANGUAGES}\b(?![ .-](?:${SOUND}))`,
  "i",
);
const LATIN_AMERICA_RX = /-(?:LA|MX|AR|CO|CL|PE|419)$/;
const LATIN_AMERICA_FLAGS = new Set(["MX", "AR", "CO", "CL", "PE", "VE"]);
const LEADING_GROUP_RX = /^\s*[[(][^\])]*[\])]/;

function languageOf(item: string): string | undefined {
  const upper = item.toUpperCase();
  const base = upper.replace(/-(?:[A-Z]{2}|419)$/, "");
  const language = WORDS[base] ?? CODES[base];
  return language === "Spanish" && LATIN_AMERICA_RX.test(upper)
    ? "Spanish (Latin America)"
    : language;
}

function flagLanguages(text: string): string[] {
  const out = new Set<string>();
  for (const flag of text.match(FLAG_RX) ?? []) {
    const code = [...flag]
      .map((letter) => String.fromCharCode(letter.codePointAt(0)! - 0x1f1e6 + 65))
      .join("");
    const language = LATIN_AMERICA_FLAGS.has(code)
      ? "Spanish (Latin America)"
      : FLAG_TO_LANGUAGE[code];
    if (language) out.add(language);
  }
  return [...out];
}

/** A name from its episode on, plus its brackets of sound: a show's name can hold "Man" or "Dan". */
function readableName(name: string): string {
  // "[S01 E05] Chainsaw Man Season 1": a leading group is no end of the name.
  const lead = LEADING_GROUP_RX.exec(name)?.[0].length ?? 0;
  const anchor = ANCHOR_RX.exec(name.slice(lead));
  const end = anchor ? lead + anchor.index : name.length;
  // The groups of sound before the end of the name; those after it come with the rest, read in
  // place. "(... Feelings in Russian)" or "(Polish Edition)" are the show's name.
  const brackets = [...name.matchAll(BRACKET_RX)]
    .filter((m) => m.index < end && speaksOfSound(m[1]))
    .map((m) => m[0]);
  return [...brackets, name.slice(end)].join(" ");
}

function speaksOfSound(inner: string): boolean {
  // "[Audio: JPN]": a label says it.
  if (inner.search(LIST_LABEL_RX) >= 0) return true;
  // "[RUS(int)]": a sound inside the file.
  const words = inner.replace(/\((?:int|ext)\)/gi, " ");
  return [ONLY_LANGUAGES_RX, SUB_WORD_RX, DUB_RX, DUAL_RX, MULTI_RX].some((rx) => rx.test(words));
}

/**
 * A line without its labelled lists, and its lists of audio. A list runs to the other kind's
 * label, to the next picture or to the line's end. One of audio also ends at the next field,
 * one of subtitles with the bracket its label stands in and at a word of sound:
 * "[Subs: ENG][Dual Audio]", "Subs: Eng Dual Audio".
 */
function takeLists(line: string): { rest: string; audio: string[]; subs: boolean } {
  const audio: string[] = [];
  // A list of subtitles that names a language says the source has them, also behind a picture.
  let subs = false;
  // Most lines hold no colon or picture of a list, and looking for a label costs more than that.
  if (!line.includes(":") && !LIST_PICTURE_RX.test(line)) return { rest: line, audio, subs };
  let rest = "";
  let done = 0;
  const labels = [...line.matchAll(LIST_LABEL_RX)];
  const isAudio = (label: RegExpMatchArray) => label[1]?.toLowerCase() === "audio";
  let next = 0;
  for (const [index, label] of labels.entries()) {
    if (label.index < done) continue;
    const from = label.index + label[0].length;
    const close = groupEnd(line, from);
    // "[Audio: JPN]" is one more bracket of a name, read where it stands.
    if (isAudio(label) && close < line.length) continue;
    next = Math.max(next, index + 1);
    while (next < labels.length && isAudio(labels[next]) === isAudio(label)) next++;
    const other = labels[next];
    let list = upTo(PICTURE_RX, line.slice(from, Math.min(other?.index ?? line.length, close)));
    if (isAudio(label)) {
      list = upTo(FIELD_RX, list);
      audio.push(list);
    } else {
      const many = MANY_LANGUAGES_RX.exec(list)?.[0].length ?? 0;
      list = list.slice(0, many) + upTo(SOUND_AFTER_SUBS_RX, list.slice(many));
      if (list.search(ITEM_RX) >= 0) subs = true;
    }
    rest += line.slice(done, from);
    done = from + list.length;
  }
  return { rest: rest + line.slice(done), audio, subs };
}

function upTo(rx: RegExp, text: string): string {
  const at = text.search(rx);
  return at < 0 ? text : text.slice(0, at);
}

/** Where the bracket that is open at `from` closes, or the line's end when none is. */
function groupEnd(line: string, from: number): number {
  let depth = 0;
  for (let at = from; at < line.length; at++) {
    if (line[at] === "[" || line[at] === "(") depth++;
    else if ((line[at] === "]" || line[at] === ")") && depth-- === 0) return at;
  }
  return line.length;
}

function readable(line: string): string {
  // "🔊 Dual Audio 📺 1080p" is read whole; "🎬 My Show S01E05" from its episode on, like any name.
  if (LABELLED_RX.test(line) && !TITLE_PICTURE_RX.test(line)) return line;
  // A file's path holds several names: "My.Show.S01.FRENCH-Grp/My Show - S01E01.mkv".
  if (isPlayableVideoPath(line)) return line.split("/").map(readableName).join(" ");
  return readableName(line);
}

/**
 * What a source says of its sound, for showing. Only the release's own words count: a flag is
 * no proof, since an add-on draws the same flags for subtitles, so flags are added only to a
 * source that speaks of dubbed or several sounds and of no subtitles.
 */
export function parseSound(stream: Stream): { dubSub: DubSub | null; soundLanguages: string[] } {
  const lines = [
    stream.title,
    stream.description,
    stream.name,
    stream.behaviorHints?.filename ?? stream.behaviorHints?.fileName,
  ]
    .filter(Boolean)
    .join("\n")
    .replace(/_/g, " ")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  // Torrentio's own line ("Dubbed / Multi Subs / 🇬🇧") repeats the name's words and says "Dubbed"
  // for a "JP-Dub" too, so its words of sound count only where the names say nothing.
  const addon = lines.filter((line) => ADDON_LINE_RX.test(line)).join("\n");
  const blank = (found: string) => " ".repeat(found.length);

  // A word for subtitles is no show's name, so it is looked for in the whole of the names.
  const whole = lines.join("\n").replace(NO_SUBS_RX, blank);
  const subGroup = lines.some((line) => SUB_GROUP_RX.test(line));
  const saysNoSubs = SAYS_NO_SUBS_RX.test(lines.join("\n"));
  // The lists of audio come first, to tell the languages they name from all the others.
  const lists = lines.map(takeLists);
  const subbed = SUB_WORD_RX.test(whole) || subGroup || lists.some((line) => line.subs);
  const audio = lists.flatMap((line) => line.audio).join("\n");
  let text = [audio, ...lists.map((line) => readable(line.rest))]
    .join("\n")
    .replace(LANGUAGE_BRACKETS_RX, (run) =>
      run.replace(/\]\s?\[/g, (gap) => " ".repeat(gap.length)),
    )
    .replace(NO_SUBS_RX, blank)
    .replace(EXTERNAL_RX, blank)
    .replace(SUBS_AFTER_RX, blank)
    .replace(SUBS_BEFORE_RX, blank);

  // Each language with where it was found, so that they come in the order the source names them.
  const found: [number, string][] = [];
  const name = (at: number, language: string | undefined) => {
    if (language) found.push([at, language]);
  };
  let dubbedIn = false;
  text = text.replace(DUBBED_IN_RX, (match, item: string, at: number) => {
    const language = languageOf(item);
    name(at, language);
    if (language !== "Japanese") dubbedIn = true;
    return blank(match);
  });
  let dual = DUAL_RX.test(text) || MULTI_RX.test(text);
  let dubbed = dubbedIn || DUB_RX.test(text) || TRACKER_DUB_RX.test(text);

  // A bracket of languages alone. Three or more without Japanese, an anime's own sound, and
  // without a word of sound are a list of subtitles: "[ESP-LAT-ENG]".
  text = text.replace(BRACKET_RX, (match, inner: string, at: number) => {
    if (!ONLY_LANGUAGES_RX.test(inner)) return match;
    const languages = (inner.match(ITEM_RX) ?? []).map(languageOf);
    const subtitles = languages.length > 2 && !languages.includes("Japanese") && !dual && !dubbed;
    if (!subtitles) languages.forEach((language) => name(at, language));
    return blank(match);
  });
  for (const m of text.slice(0, audio.length).matchAll(ITEM_RX)) {
    name(m.index, languageOf(m[0]));
  }
  for (const m of text.matchAll(NAMED_RX)) {
    if (m.index < audio.length) continue;
    const word = m[1].toUpperCase();
    if (ALSO_WORDS.has(word) && m[1] !== word) continue;
    const beside =
      LANGUAGE_BEFORE_RX.test(text.slice(0, m.index)) ||
      LANGUAGE_AFTER_RX.test(text.slice(m.index + m[1].length));
    if (!ALONE_NO_LANGUAGE.has(word) || beside) name(m.index, WORDS[word]);
  }
  // Where a list of audio names the sound, no other word of the source does.
  const listed = found.filter(([at]) => at < audio.length);
  const said = (listed.length > 0 ? listed : found).sort((a, b) => a[0] - b[0]);
  const named = [...new Set(said.map(([, language]) => language))];
  const unnamed = named.length === 0;
  const dubWord = named.every((language) => language === "Japanese") && DUB_WORD_RX.exec(text);
  const kinds = dubWord ? DUB_WORDS[dubWord[1].toLowerCase()] : undefined;
  if (kinds) named.push(kinds[0]);
  if (!dual && !dubbed && named.length === 0) {
    dual = /\b(?:Dual|Multi) Audio\b/.test(addon);
    dubbed = addon.includes("Dubbed");
  }

  let dubSub: DubSub | null = null;
  if (dual || named.length > 1) dubSub = "dual";
  else if (dubbed || named.some((language) => language !== "Japanese")) dubSub = "dub";
  else if (subbed || (named.length > 0 && !saysNoSubs)) dubSub = "sub";

  const flags = flagLanguages(addon);
  // Subtitles that are only said to be many name no language that a flag could be.
  const onlyManySubs = () => !subGroup && !SUB_WORD_RX.test(whole.replace(MANY_SUBS_RX, blank));
  const flagsSay =
    unnamed &&
    (dual || dubbed) &&
    (subbed ? !dual && flags.length === 1 && onlyManySubs() : flags.length <= (dual ? 2 : 3));
  const flagged = flagsSay ? flags.filter((flag) => !kinds || kinds.includes(flag)) : [];
  return { dubSub, soundLanguages: flagged.length > 0 ? flagged : named };
}
