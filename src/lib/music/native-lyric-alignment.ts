/** Align native lyric text to existing timed lines, without altering playback timing.
 * Korean romanization has many spellings, so use phonetic similarity and a monotonic
 * sequence alignment rather than matching arbitrary lines by index or timestamp. */
const HANGUL = /\p{Script=Hangul}/u;
const DEVANAGARI = /\p{Script=Devanagari}/u;
const LATIN = /\p{Script=Latin}/u;
const INITIAL = [
  "g",
  "kk",
  "n",
  "d",
  "tt",
  "r",
  "m",
  "b",
  "pp",
  "s",
  "ss",
  "",
  "j",
  "jj",
  "ch",
  "k",
  "t",
  "p",
  "h",
];
const VOWEL = [
  "a",
  "ae",
  "ya",
  "yae",
  "eo",
  "e",
  "yeo",
  "ye",
  "o",
  "wa",
  "wae",
  "oe",
  "yo",
  "u",
  "wo",
  "we",
  "wi",
  "yu",
  "eu",
  "ui",
  "i",
];
const FINAL = [
  "",
  "k",
  "k",
  "ks",
  "n",
  "nj",
  "nh",
  "t",
  "l",
  "lk",
  "lm",
  "lb",
  "ls",
  "lt",
  "lp",
  "lh",
  "m",
  "p",
  "ps",
  "t",
  "t",
  "ng",
  "t",
  "t",
  "k",
  "t",
  "p",
  "h",
];

function romanize(value: string): string {
  return [...value.normalize("NFC")]
    .map((letter) => {
      const code = letter.charCodeAt(0) - 0xac00;
      if (code < 0 || code >= 11172) return letter;
      return (
        INITIAL[Math.floor(code / 588)] + VOWEL[Math.floor((code % 588) / 28)] + FINAL[code % 28]
      );
    })
    .join("");
}

function normalized(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function phonetic(value: string): string {
  return normalized(romanize(value))
    .replace(/(?:eo|eu|ae|oe|ue)/g, "e")
    .replace(/(?:ch|sh)/g, "s")
    .replace(/[kg]/g, "k")
    .replace(/[dt]/g, "t")
    .replace(/[pb]/g, "p")
    .replace(/[lr]/g, "r")
    .replace(/(.)\1+/g, "$1");
}

// Hindi transliteration is deliberately used for matching, not for display.
// Collapse common spelling variants and use consonants to tolerate schwa
// deletion, long vowels and informal Roman Hindi spelling.
const HINDI_CONSONANTS: Record<string, string> = Object.fromEntries(
  [..."कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह"].map((c, i) => [
    c,
    [
      "k",
      "kh",
      "g",
      "gh",
      "n",
      "ch",
      "chh",
      "j",
      "jh",
      "n",
      "t",
      "th",
      "d",
      "dh",
      "n",
      "t",
      "th",
      "d",
      "dh",
      "n",
      "p",
      "ph",
      "b",
      "bh",
      "m",
      "y",
      "r",
      "l",
      "v",
      "sh",
      "sh",
      "s",
      "h",
    ][i]!,
  ]),
);
const HINDI_VOWELS: Record<string, string> = {
  अ: "a",
  आ: "a",
  इ: "i",
  ई: "i",
  उ: "u",
  ऊ: "u",
  ऋ: "ri",
  ए: "e",
  ऐ: "ai",
  ओ: "o",
  औ: "au",
  "ा": "a",
  "ि": "i",
  "ी": "i",
  "ु": "u",
  "ू": "u",
  "ृ": "ri",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ं": "n",
  "ँ": "n",
  "ः": "h",
};
function hindiKey(value: string): string {
  let out = "";
  for (const c of value.normalize("NFD")) {
    if (c === "़" || c === "्") continue;
    out += HINDI_CONSONANTS[c] ?? HINDI_VOWELS[c] ?? c;
  }
  return normalized(out)
    .replace(/(?:chh|ch)/g, "c")
    .replace(/sh/g, "s")
    .replace(/([kgtdpbj])h/g, "$1")
    .replace(/w/g, "v")
    .replace(/q/g, "k")
    .replace(/z/g, "j")
    .replace(/(.)\1+/g, "$1");
}
function hindiSimilarity(a: string, b: string): number {
  const full = similarity(a, b);
  const x = a.replace(/[aeiou]/g, ""),
    y = b.replace(/[aeiou]/g, "");
  if (Math.min(x.length, y.length) < 4) return full;
  return Math.max(full, 0.75 * similarity(x, y) + 0.25 * full);
}

function similarity(a: string, b: string): number {
  if (!a || !b || a.length > 240 || b.length > 240) return 0;
  if (Math.min(a.length, b.length) / Math.max(a.length, b.length) < 0.6) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j]!;
      row[j] = Math.min(old + 1, row[j - 1]! + 1, diagonal + Number(a[i - 1] !== b[j - 1]));
      diagonal = old;
    }
  }
  return 1 - row[b.length]! / Math.max(a.length, b.length);
}

export function alignNativeLyrics(
  original: readonly { text: string }[],
  native: readonly { text: string }[],
): (string | null)[] | null {
  if (!original.length || !native.length || original.length > 300 || native.length > 300)
    return null;
  const script = native.some((line) => HANGUL.test(line.text))
    ? HANGUL
    : native.some((line) => DEVANAGARI.test(line.text))
      ? DEVANAGARI
      : null;
  if (!script || original.some((line) => script.test(line.text))) return null;
  const keyFor = script === DEVANAGARI ? hindiKey : phonetic;
  const compare = script === DEVANAGARI ? hindiSimilarity : similarity;
  const a = original.flatMap((line, index) =>
    LATIN.test(line.text) ? [{ text: line.text, index, key: keyFor(line.text) }] : [],
  );
  const b = native.flatMap((line) =>
    line.text.trim() ? [{ text: line.text, key: keyFor(line.text) }] : [],
  );
  if (!a.length || !b.length || Math.abs(a.length - b.length) > Math.max(5, a.length * 0.25))
    return null;

  const width = b.length + 1;
  const scores = new Float64Array((a.length + 1) * width).fill(-Infinity);
  const steps = new Uint8Array(scores.length);
  const splits = new Map<number, [string, string]>();
  scores[0] = 0;
  const put = (i: number, j: number, score: number, step: number) => {
    const at = i * width + j;
    if (score > scores[at]!) {
      scores[at] = score;
      steps[at] = step;
    }
  };
  for (let i = 0; i <= a.length; i++) {
    for (let j = 0; j <= b.length; j++) {
      const score = scores[i * width + j]!;
      if (!Number.isFinite(score)) continue;
      if (i < a.length) put(i + 1, j, score - 0.5, 1);
      if (j < b.length) put(i, j + 1, score - 0.5, 2);
      if (i >= a.length || j >= b.length || Math.abs(i / a.length - j / b.length) > 0.22) continue;
      for (const count of [1, 2]) {
        if (j + count > b.length) continue;
        const group = b.slice(j, j + count);
        const key = group.map((line) => line.key).join("");
        const match = compare(a[i]!.key, key);
        // Very short phrases require exact evidence; merged lines need stronger evidence.
        const minimum =
          Math.min(a[i]!.key.length, key.length) < 5
            ? 1
            : count === 2
              ? 0.76
              : script === DEVANAGARI
                ? 0.7
                : 0.6;
        if (match >= minimum) put(i + 1, j + count, score + match - (count - 1) * 0.12, count + 2);
      }
      // Some native uploads combine two separately timed Roman Hindi phrases.
      // Require both parts to match independently before accepting a word boundary.
      if (script === DEVANAGARI && i + 1 < a.length) {
        const words = b[j]!.text.trim().split(/\s+/);
        if (words.length > 1 && words.length <= 24) {
          for (let k = 1; k < words.length; k++) {
            const left = words.slice(0, k).join(" ");
            const right = words.slice(k).join(" ");
            const leftKey = keyFor(left),
              rightKey = keyFor(right);
            const first = compare(a[i]!.key, leftKey);
            const second = compare(a[i + 1]!.key, rightKey);
            if (
              first < (Math.min(leftKey.length, a[i]!.key.length) < 5 ? 1 : 0.74) ||
              second < (Math.min(rightKey.length, a[i + 1]!.key.length) < 5 ? 1 : 0.74)
            )
              continue;
            const at = (i + 2) * width + j + 1;
            const total = score + first + second - 0.15;
            if (total > scores[at]!) {
              put(i + 2, j + 1, total, 5);
              splits.set(at, [left, right]);
            }
          }
        }
      }
    }
  }
  const result: (string | null)[] = original.map(() => null);
  let matched = 0,
    nativeMatched = 0,
    i = a.length,
    j = b.length;
  while (i || j) {
    const step = steps[i * width + j];
    if (step === 1) {
      i--;
      continue;
    }
    if (step === 2) {
      j--;
      continue;
    }
    if (step === 5) {
      const parts = splits.get(i * width + j);
      if (!parts) return null;
      for (let k = 1; k >= 0; k--) {
        i--;
        matched++;
        if (script.test(parts[k]!)) {
          result[a[i]!.index] = parts[k]!;
          nativeMatched++;
        }
      }
      j--;
      continue;
    }
    if (step !== 3 && step !== 4) return null;
    const count = step - 2;
    const line = b
      .slice(j - count, j)
      .map((item) => item.text)
      .join(" ");
    i--;
    j -= count;
    matched++;
    if (script.test(line)) {
      result[a[i]!.index] = line;
      nativeMatched++;
    }
  }
  // Reject unrelated lyrics even if a few English chorus lines happen to match.
  return matched >= Math.ceil(a.length * 0.65) &&
    nativeMatched >= Math.max(2, Math.ceil(a.length * 0.3))
    ? result
    : null;
}
