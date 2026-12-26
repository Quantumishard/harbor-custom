import { LANGUAGES, type UiLanguage } from "@/lib/i18n";
import {
  translateReviews,
  translateWithAi,
  type ReviewTranslationAi,
} from "@/lib/review-translation";
import type { LyricLine } from "./lyrics";

// Lines are translated in blocks so the model sees enough context for slang and imagery.
const AI_BATCH = 20;
const GOOGLE_CONTEXT_LINES = 6;
const GOOGLE_CONTEXT_BUDGET = 1500;
const CACHE_MAX = 16;

const cache = new Map<string, (string | null)[]>();

const cacheKey = (to: UiLanguage, texts: string[], ai: boolean): string =>
  `${to}\u0000${ai ? "ai" : "google"}\u0000${texts.join("\n")}`;

/**
 * Recognize standalone rude Japanese interjections, not adjectives describing
 * actual noise. Preserve the number of utterances and emphatic particles.
 */
function standaloneJapaneseInterjection(text: string, to: UiLanguage): string | null {
  if (to !== "en") return null;
  let rest = text.trim();
  const question = /^(?:\u306f[\u3041\u3042\u30fc]*|\u3048[\u3047\u3048\u30fc]*)[?\uff1f]\s*/u.exec(
    rest,
  );
  if (question) rest = rest.slice(question[0].length);
  const utterances: string[] = [];
  const interjection =
    /^(?:\u3046\u308b\u305b[\u3047\u3048\u30fc]|\u3046\u3063\u305b[\u3047\u3048\u30fc]|\u3046\u3063\u3055\u3044|\u9ed9\u308c|\u3060\u307e\u308c)([\u3088\u308f\u306a\u305e\u305c]?)\s*[!\uff01\u3001,\u3002.]?\s*/u;
  while (rest) {
    const match = interjection.exec(rest);
    if (!match) return null;
    const emphatic = /[\u3047\u3048\u30fc]/u.test(match[0]) && !!match[1];
    utterances.push(emphatic ? "shut the hell up" : "shut up");
    rest = rest.slice(match[0].length);
  }
  if (!utterances.length) return null;
  const sentence = utterances.join(", ");
  return (question ? "Huh? " : "") + sentence[0]!.toUpperCase() + sentence.slice(1) + "!";
}

/** Reject obvious decoder loops, while allowing repetition in the original. */
function usableTranslation(source: string, candidate: string | null | undefined): string | null {
  const value = candidate?.trim();
  if (!value) return null;
  const words = value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  // Only reject extreme expansion. Lyrics can intentionally repeat words,
  // including words translated from another language.
  const sourceLength = Array.from(source.replace(/\s/gu, "")).length;
  if (Array.from(value.replace(/\s/gu, "")).length <= sourceLength * 2) return value;
  const compactSource = source.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  let run = 1;
  for (let i = 1; i < words.length; i++) {
    run = words[i] === words[i - 1] ? run + 1 : 1;
    if (run >= 8) {
      // Short non-Latin words may legitimately expand in translation. Allow
      // an equally long repeated sequence in the source, even without spaces.
      const repeatedSource = /(.{1,24})\1{7,}/u.test(compactSource);
      if (!repeatedSource) return null;
    }
  }
  return value;
}

type GoogleLyricLine = { text: string; source: string; suffix?: string };

// A conservative source-side vocabulary for Romanized Hindi/Urdu. Only
// convert a span if every word is known and several distinct words match;
// never transliterate unknown English words or artist names by guessing.
const romanizedIndoAryan: Record<string, string> = {
  main: "मैं",
  mai: "मैं",
  mein: "में",
  me: "में",
  asli: "असली",
  hoon: "हूँ",
  hun: "हूँ",
  hu: "हूँ",
  hai: "है",
  hain: "हैं",
  hum: "हम",
  ham: "हम",
  tum: "तुम",
  tu: "तू",
  aap: "आप",
  mera: "मेरा",
  meri: "मेरी",
  mere: "मेरे",
  tera: "तेरा",
  teri: "तेरी",
  tere: "तेरे",
  mujhe: "मुझे",
  tujhe: "तुझे",
  dil: "दिल",
  pyaar: "प्यार",
  pyar: "प्यार",
  kya: "क्या",
  ka: "का",
  ki: "की",
  ke: "के",
  se: "से",
  ko: "को",
  nahin: "नहीं",
  nahi: "नहीं",
  na: "ना",
  aur: "और",
  par: "पर",
  sach: "सच",
  jhooth: "झूठ",
  tareef: "तारीफ़",
  taareef: "तारीफ़",
  tarif: "तारीफ़",
  mumkin: "मुमकिन",
  husn: "हुस्न",
  jaana: "जानाँ",
  jaanan: "जानाँ",
  jaanaan: "जानाँ",
  mahboob: "महबूब",
  khubsurti: "खूबसूरती",
};

function romanizedHindiUrdu(text: string, to: UiLanguage): GoogleLyricLine | null {
  const tail = to === "en" ? /,\s*(no cap|for real|no lie)[.!?]?\s*$/i.exec(text) : null;
  const body = tail ? text.slice(0, tail.index) : text;
  // Expand common Urdu izafat and idiomatic adverbs to ordinary equivalents.
  const expanded = body
    .replace(/\bhusn[\s-]+e[\s-]+jaa?naa?n?\b/gi, "mahboob ki khubsurti")
    .replace(/\basli\s+(?:mein|me)\b/gi, "sach mein");
  const words = expanded.toLowerCase().match(/[a-z]+/g) ?? [];
  if (
    new Set(words).size < 3 ||
    !words.every((word) => Object.hasOwn(romanizedIndoAryan, word)) ||
    !words.some((word) =>
      /^(?:hoon|hun|hai|hain|nahin|nahi|mumkin|mujhe|tujhe|pyaar|pyar)$/.test(word),
    ) ||
    !/^[a-z\s,.'!?-]+$/i.test(expanded)
  )
    return null;
  return {
    text: expanded.replace(/[a-z]+/gi, (word) => romanizedIndoAryan[word.toLowerCase()]!),
    source: "auto",
    suffix: tail ? ", " + tail[1] : undefined,
  };
}

/** Normalize only well-defined colloquial expressions for the machine fallback.
 * The AI and original timed lyric text always receive the unmodified words. */
function prepareGoogleLine(text: string, to: UiLanguage): GoogleLyricLine {
  const indoAryan = romanizedHindiUrdu(text, to);
  if (indoAryan) return indoAryan;
  // Egyptian Arabic: the adverb tamalli means "always", not the verb "dictate".
  const egyptian = text
    .replace(/(^|\s)تملي(?=\s+معا(?:ك[يو]?|يا|نا|هم)(?:\s|$|[،.!؟]))/gu, "$1دائمًا")
    .replace(/(^|\s)معاك(?=\s|$|[،.!؟])/gu, "$1معك");
  if (egyptian !== text && /تملي/u.test(text)) return { text: egyptian, source: "auto" };
  // Caribbean Spanish family address: tití before a personal pronoun and verb.
  const caribbean = text.replace(
    /(^|\s)tití(?=\s+(?:me|te|nos|le|les)\s+\p{L})/giu,
    (_match, space: string) => space + "tía",
  );
  if (caribbean !== text) return { text: caribbean, source: "auto" };
  // French phonetic spelling of the colloquial question "où t'es", attached
  // to a family vocative. Require a question, not an arbitrary proper noun.
  const french = /[?？]|où\s+t['’]es/iu.test(text)
    ? text.replace(/\b(papa|maman)ou(?:t(?:ai|é|es))\b/giu, "$1 où t'es")
    : text;
  if (french !== text) return { text: french, source: "auto" };
  // Korean copular slang 찐 (genuine/the real deal); don't rewrite 찐 as
  // a participle describing steamed food or as part of a longer word.
  const korean = text
    .replace(/(^|\s)찐(이야|이다|이네|이지)(?=\s|$|[!?.！？，])/gu, "$1진짜$2")
    .replace(/진짜이야/gu, "진짜야")
    .replace(/진짜이네/gu, "진짜네");
  if (korean !== text) return { text: korean, source: "auto" };
  // Traditional Chinese sung sound effects. Separate repeated sounds so
  // they aren't romanized as a made-up English word; 兮 is a lyrical particle.
  const chinese = text.replace(
    /([哼哈嘿呵嗨]{2,})兮(?=\s*$|[。！？!?])/gu,
    (_match, sounds: string) => Array.from(sounds).join(" "),
  );
  if (chinese !== text)
    return {
      text: chinese,
      source: /[雙截棍體學風國]/u.test(text) ? "zh-TW" : "zh-CN",
    };
  // English rap discourse marker. Do not change a literal "no cap on ..."
  // or a reference to clothing. A target-English line is already readable.
  if (to !== "en" && /^(?:no cap)[.!?]?$/i.test(text.trim()))
    return { text: "honestly", source: "en" };
  return { text, source: "auto" };
}

function instructions(to: UiLanguage): string {
  const language = LANGUAGES.find((entry) => entry.code === to)?.label ?? to;
  return `You translate song lyrics into ${language}. Lyrics may be romanized: for example Hindi or Urdu (Hinglish), Korean, Japanese, Mandarin, Arabic, and other languages written in Latin letters. Infer the language from surrounding lines and interpret romanized words in that language, not as English. Preserve genuine English and other code-switched phrases according to their meaning. Do not invent meanings for ambiguous romanization. Read the entire passage before translating: resolve pronouns, idioms, and sentences that continue across multiple lines from neighboring lines, while keeping each line in its corresponding tag. Translate the entire line, including every word: never drop a part of the line or copy only the words already in ${language}. Write natural, emotionally faithful ${language} the way a native listener would read it, preserving tone, slang, imagery and the original line order. Interpret colloquial contractions and rude interjections as a native speaker would, and preserve deliberate repetition without adding repetitions or inventing words. Keep artist names, song titles and place names as they are, but translate idioms and slang instead of transliterating them. Each line is wrapped in <rN>…</rN>. Return one translated line inside every tag and nothing outside the tags.`;
}

async function run(
  lines: LyricLine[],
  to: UiLanguage,
  ai: ReviewTranslationAi | null,
): Promise<(string | null)[]> {
  const texts = lines.map((line) => line.text);
  const result: (string | null)[] = texts.map(() => null);

  if (ai?.key.trim()) {
    for (let start = 0; start < texts.length; start += AI_BATCH) {
      const batch = texts.slice(start, start + AI_BATCH);
      const translated = await translateWithAi(batch, ai, instructions(to)).catch(() => []);
      translated.forEach((text, index) => {
        if (index < batch.length) result[start + index] = usableTranslation(batch[index]!, text);
      });
    }
  }

  // Prefer a reliable lexical meaning over a known weak machine-translation path.
  for (let index = 0; index < texts.length; index++) {
    if (result[index] == null) result[index] = standaloneJapaneseInterjection(texts[index]!, to);
  }

  const missing = texts
    .map((_, index) => index)
    .filter((index) => result[index] == null && texts[index]!.trim());
  if (missing.length) {
    // Send contiguous phrases together so Google sees their surrounding context.
    // Only trust a multiline answer when it preserves every line boundary.
    // Never shift a translated line into a different timestamp.
    const prepared = texts.map((text) => prepareGoogleLine(text, to));
    const groups: number[][] = [];
    for (const index of missing) {
      const group = groups.at(-1);
      const joined =
        group
          ?.map((i) => prepared[i]!.text)
          .concat(prepared[index]!.text)
          .join("\n") ?? "";
      if (
        group &&
        index === group.at(-1)! + 1 &&
        prepared[group[0]!]!.source === prepared[index]!.source &&
        group.length < GOOGLE_CONTEXT_LINES &&
        joined.length <= GOOGLE_CONTEXT_BUDGET / 3 &&
        encodeURIComponent(
          joined.replace(
            /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
            "\uFFFD",
          ),
        ).length <= GOOGLE_CONTEXT_BUDGET
      )
        group.push(index);
      else groups.push([index]);
    }
    const blocks = groups.filter((group) => group.length > 1);
    if (blocks.length) {
      for (const source of new Set(blocks.map((group) => prepared[group[0]!]!.source))) {
        const matching = blocks.filter((group) => prepared[group[0]!]!.source === source);
        const contextual = await translateReviews(
          matching.map((group) => group.map((index) => prepared[index]!.text).join("\n")),
          to,
          null,
          source,
        ).catch(() => []);
        matching.forEach((group, i) => {
          const translated = contextual[i]?.split(/\r?\n/).map((line) => line.trim());
          if (translated?.length !== group.length || translated.some((line) => !line)) return;
          group.forEach((index, j) => {
            const value = usableTranslation(texts[index]!, translated[j]);
            result[index] = value ? value + (prepared[index]!.suffix ?? "") : null;
          });
        });
      }
    }
    const remaining = missing.filter((index) => result[index] == null);
    if (remaining.length) {
      for (const source of new Set(remaining.map((index) => prepared[index]!.source))) {
        const matching = remaining.filter((index) => prepared[index]!.source === source);
        const google = await translateReviews(
          matching.map((index) => prepared[index]!.text),
          to,
          null,
          source,
        );
        google.forEach((text, index) => {
          const at = matching[index];
          if (at === undefined) return;
          const value = usableTranslation(texts[at]!, text);
          result[at] = value ? value + (prepared[at]!.suffix ?? "") : null;
        });
      }
    }
  }
  return result;
}

/** Translated lyric text for each line, in order; null where translation failed. */
export function translateLyrics(
  lines: LyricLine[],
  to: UiLanguage,
  ai: ReviewTranslationAi | null,
): Promise<(string | null)[]> {
  const texts = lines.map((line) => line.text);
  const key = cacheKey(to, texts, !!ai?.key.trim());
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return Promise.resolve(hit);
  }
  return run(lines, to, ai).then((result) => {
    // Never cache a failed or partial attempt; "Try again" must actually retry.
    const complete = lines.every((line, index) => !line.text.trim() || result[index] != null);
    if (complete) {
      cache.set(key, result);
      while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    }
    return result;
  });
}
