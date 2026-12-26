import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

type LoadMocks = Record<string, unknown>;

function load(mocks: LoadMocks) {
  const source = readFileSync("src/lib/music/lyrics-translation.ts", "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {} as {
    translateLyrics: (
      lines: { at: number; text: string }[],
      to: string,
      ai: { key: string; model: string; groq: boolean } | null,
    ) => Promise<(string | null)[]>;
  };
  new Function("require", "exports", compiled)((name: string) => {
    assert.ok(name in mocks, `unexpected import ${name}`);
    return mocks[name];
  }, exports);
  return exports;
}

const LANGUAGES = [{ code: "en", label: "English" }];
const lines = [
  { at: 0, text: "Main Asli Mein Asli Hoon, No Cap" },
  { at: 4, text: "Beat'on Pe Jungli Hoon, No Cap" },
];

test("translated lyrics keep their line order and use the lyrics prompt", async () => {
  const calls: { texts: string[]; instructions: string }[] = [];
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async (texts: string[], _ai: unknown, instructions: string) => {
        calls.push({ texts, instructions });
        return texts.map((text) => `EN:${text}`);
      },
      translateReviews: async () => [],
    },
  });

  assert.deepEqual(await translateLyrics(lines, "en", { key: "key", model: "", groq: false }), [
    "EN:Main Asli Mein Asli Hoon, No Cap",
    "EN:Beat'on Pe Jungli Hoon, No Cap",
  ]);
  assert.deepEqual(
    calls[0]?.texts,
    lines.map((line) => line.text),
  );
  assert.match(calls[0]?.instructions ?? "", /Hinglish/);
  assert.match(calls[0]?.instructions ?? "", /Hindi or Urdu/);
  assert.match(calls[0]?.instructions ?? "", /Korean, Japanese/);
});

test("missing AI lines fall back to Google translation", async () => {
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async () => [null, "AI second"],
      translateReviews: async (texts: string[]) => texts.map((text) => `G:${text}`),
    },
  });

  assert.deepEqual(await translateLyrics(lines, "en", { key: "key", model: "", groq: false }), [
    "G:\u092e\u0948\u0902 \u0938\u091a \u092e\u0947\u0902 \u0905\u0938\u0932\u0940 \u0939\u0942\u0901, No Cap",
    "AI second",
  ]);
});

test("a failed attempt is not cached, so Try again really retries", async () => {
  let calls = 0;
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async () => {
        calls += 1;
        return calls === 1 ? [null, null] : ["first", "second"];
      },
      translateReviews: async () => [null, null],
    },
  });

  assert.deepEqual(await translateLyrics(lines, "en", { key: "key", model: "", groq: false }), [
    null,
    null,
  ]);
  assert.deepEqual(await translateLyrics(lines, "en", { key: "key", model: "", groq: false }), [
    "first",
    "second",
  ]);
  assert.equal(calls, 2);
});

test("long lyrics are translated in context-sized batches", async () => {
  const texts = Array.from({ length: 45 }, (_, index) => `line ${index}`);
  let batches = 0;
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async (batch: string[]) => {
        batches += 1;
        return batch.map((text) => `EN:${text}`);
      },
      translateReviews: async () => [],
    },
  });

  const result = await translateLyrics(
    texts.map((text, index) => ({ at: index, text })),
    "en",
    { key: "key", model: "", groq: false },
  );
  assert.equal(batches, 3);
  assert.equal(result.length, 45);
});

test("Google gets contiguous lyric context and preserves the original line positions", async () => {
  const calls: string[][] = [];
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async () => [],
      translateReviews: async (texts: string[]) => {
        calls.push(texts);
        return texts.map((text) =>
          text.includes("\n") ? "first translated\nsecond translated" : "single translated",
        );
      },
    },
  });
  const source = [
    { at: 1, text: "first line" },
    { at: 2, text: "second line" },
    { at: 3, text: "" },
    { at: 4, text: "last line" },
  ];
  assert.deepEqual(await translateLyrics(source, "en", null), [
    "first translated",
    "second translated",
    null,
    "single translated",
  ]);
  assert.deepEqual(calls, [["first line\nsecond line"], ["last line"]]);
});

test("Google context that merges lines falls back without moving a caption", async () => {
  const calls: string[][] = [];
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async () => [],
      translateReviews: async (texts: string[]) => {
        calls.push(texts);
        return texts.map((text) => (text.includes("\n") ? "merged" : "EN:" + text));
      },
    },
  });
  const source = [
    { at: 0, text: "bonjour" },
    { at: 4, text: "au revoir" },
  ];
  assert.deepEqual(
    await translateLyrics(source, "en", null),
    source.map((line) => "EN:" + line.text),
  );
  assert.equal(calls.length, 2);
});

test("standalone Japanese slang keeps its meaning and actual repetition without calling Google", async () => {
  let googleCalls = 0;
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async () => [],
      translateReviews: async (texts: string[]) => {
        googleCalls++;
        return texts.map(() => "ordinary translated sentence");
      },
    },
  });
  const source = [
    "\u3046\u3063\u305b\u3047\u3046\u3063\u305b\u3047\u3046\u3063\u305b\u3047\u308f",
    "\u306f\u3041\uff1f\u3046\u3063\u305b\u3047 \u3046\u3063\u305b\u3047 \u3046\u3063\u305b\u3047\u308f",
    "\u3046\u308b\u305b\u3048\u3088\uff01",
    "\u9ed9\u308c\uff01",
    "\u3046\u308b\u305b\u3048\u97f3",
  ];
  const result = await translateLyrics(
    source.map((text, at) => ({ at, text })),
    "en",
    null,
  );
  assert.deepEqual(result, [
    "Shut up, shut up, shut the hell up!",
    "Huh? Shut up, shut up, shut the hell up!",
    "Shut the hell up!",
    "Shut up!",
    "ordinary translated sentence",
  ]);
  assert.equal(googleCalls, 1);
});

test("machine translation loops are rejected and retried without moving line positions", async () => {
  const bad = "It's so hot, so so so so so so so so so so so such";
  const source = [
    { at: 1, text: "\u305d\u3046\u3060\u306d" },
    { at: 2, text: "\u660e\u65e5" },
  ];
  const calls: string[][] = [];
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async () => [bad, null],
      translateReviews: async (texts: string[]) => {
        calls.push(texts);
        return texts.map((text) => (text.includes("\n") ? bad + "\nTomorrow" : "That's right"));
      },
    },
  });
  assert.deepEqual(await translateLyrics(source, "en", { key: "key", model: "", groq: false }), [
    "That's right",
    "Tomorrow",
  ]);
  assert.deepEqual(calls, [[source.map((line) => line.text).join("\n")], [source[0]!.text]]);
});

test("real repetition is retained and persistent translation loops are not cached", async () => {
  const source = [
    { at: 0, text: "\u611b".repeat(8) },
    { at: 1, text: "\u660e\u65e5" },
  ];
  const repeated = "love ".repeat(8).trim();
  const bad = "so ".repeat(12).trim();
  let fixed = false;
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async () => [],
      translateReviews: async (texts: string[]) =>
        texts.map((text) =>
          text.includes("\n")
            ? repeated + "\n" + (fixed ? "Tomorrow" : bad)
            : fixed
              ? "Tomorrow"
              : bad,
        ),
    },
  });
  assert.deepEqual(await translateLyrics(source, "en", null), [repeated, null]);
  fixed = true;
  assert.deepEqual(await translateLyrics(source, "en", null), [repeated, "Tomorrow"]);
});

test("machine fallback normalizes evidenced dialect spellings without changing lyric indices", async () => {
  const requests: { text: string; source: string }[] = [];
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async () => [],
      translateReviews: async (texts: string[], _to: string, _ai: unknown, source: string) =>
        texts.map((text) => {
          requests.push({ text, source });
          return "translation";
        }),
    },
  });
  const cases = [
    ["Main asli mein asli hoon, no cap", "en", "मैं सच में असली हूँ", "auto", "translation, no cap"],
    [
      "Husn-e-jaana ki tareef mumkin nahi",
      "en",
      "महबूब की खूबसूरती की तारीफ़ मुमकिन नहीं",
      "auto",
      "translation",
    ],
    ["تملي معاك", "en", "دائمًا معك", "auto", "translation"],
    ["Tití me preguntó", "en", "tía me preguntó", "auto", "translation"],
    ["Où t’es, papaoutai ?", "en", "Où t’es, papa où t'es ?", "auto", "translation"],
    ["찐이야 찐이야 찐이야", "en", "진짜야 진짜야 진짜야", "auto", "translation"],
    ["快使用雙截棍 哼哼哈兮", "en", "快使用雙截棍 哼 哼 哈", "zh-TW", "translation"],
    ["no cap", "fr", "honestly", "en", "translation"],
  ];
  for (const [text, to, expected, source, result] of cases) {
    assert.deepEqual(await translateLyrics([{ at: 23, text }], to, null), [result]);
    assert.deepEqual(requests.pop(), { text: expected, source });
  }
});

test("normalization avoids rewriting ambiguous ordinary sentences and the AI gets original lyrics", async () => {
  const seen: string[] = [];
  const { translateLyrics } = load({
    "@/lib/i18n": { LANGUAGES },
    "@/lib/review-translation": {
      translateWithAi: async (texts: string[]) => {
        seen.push(...texts);
        return texts.map(() => "AI result");
      },
      translateReviews: async (texts: string[]) => {
        seen.push(...texts);
        return texts.map(() => "Google result");
      },
    },
  });
  const unchanged = [
    "Main road",
    "no cap on prices",
    "찐 감자",
    "تملي عليه الدرس",
    "Papaoutai",
    "Нас не догонят",
  ];
  for (const text of unchanged) {
    await translateLyrics([{ at: 0, text }], "fr", null);
    assert.equal(seen.pop(), text);
  }
  const text = "Main asli mein asli hoon, no cap";
  assert.deepEqual(
    await translateLyrics([{ at: 0, text }], "en", { key: "key", model: "", groq: false }),
    ["AI result"],
  );
  assert.equal(seen.pop(), text);
});
