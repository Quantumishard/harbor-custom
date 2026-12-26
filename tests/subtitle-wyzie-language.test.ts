// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { searchWyzie } from "../src/lib/subtitles/providers/wyzie.ts";

test("Wyzie uses a known display language instead of inventing English", async () => {
  const results = await searchWyzie(
    { imdbId: "tt1234567" },
    "test-api-key",
    async () =>
      new Response(
        JSON.stringify([
          { id: 1, url: "https://example.test/ar.srt", display: "Arabic" },
          { id: 2, url: "https://example.test/ar2.srt", language: "ara", display: "Arabic" },
          { id: 3, url: "https://example.test/unknown.srt" },
          { id: 4, url: "https://example.test/en.srt", language: "en", display: "Arabic" },
        ]),
      ),
  );
  assert.deepEqual(
    results.map((r) => r.lang),
    ["ar", "ar", "", "en"],
  );
});

type FetchCall = { url: URL; init?: RequestInit };

function recordingFetch(body: unknown, calls: FetchCall[]): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const raw = input instanceof Request ? input.url : String(input);
    calls.push({ url: new URL(raw), init });
    return new Response(JSON.stringify(body));
  }) as typeof fetch;
}

test("Wyzie sends no request without an API key", async () => {
  for (const key of [null, undefined, "", "   "]) {
    const calls: FetchCall[] = [];
    const results = await searchWyzie({ imdbId: "tt1234567" }, key, recordingFetch([], calls));
    assert.deepEqual(results, []);
    assert.equal(calls.length, 0);
  }
});

test("Wyzie sends the API key only as the key query parameter", async () => {
  const calls: FetchCall[] = [];
  const key = "test-key-123";
  const results = await searchWyzie(
    { imdbId: "tt7654321", langs: ["EN", "ar"] },
    key,
    recordingFetch([], calls),
  );

  assert.deepEqual(results, []);
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url.searchParams.getAll("key").length, 1);
  assert.equal(url.searchParams.get("key"), key);
  assert.equal(url.searchParams.get("id"), "tt7654321");
  assert.equal(url.searchParams.get("source"), "all");
  assert.equal(url.searchParams.get("language"), "en,ar");
  // The key must not leak into another parameter or a header.
  assert.equal((url.toString().match(new RegExp(key, "g")) ?? []).length, 1);
  assert.ok(!JSON.stringify(init?.headers ?? {}).includes(key));
});

test("Wyzie maps release, download count and file name and flags machine rows", async () => {
  const calls: FetchCall[] = [];
  const results = await searchWyzie(
    { imdbId: "tt1234567" },
    "test-key",
    recordingFetch(
      [
        {
          id: 11,
          url: "https://example.test/plain.srt",
          language: "en",
          display: "English",
          release: "The.Martian.2015.1080p.WEB-DL",
          fileName: "the.martian.2015.1080p.web-dl.srt",
          downloadCount: 48213,
          source: "charlie",
          ai: false,
          machine: false,
        },
        {
          id: 12,
          url: "https://example.test/machine.srt",
          language: "en",
          display: "English",
          release: "The.Martian.2015.1080p.WEB-DL",
          fileName: "machine.srt",
          downloadCount: 7,
          machine: true,
        },
        {
          id: "ai-es",
          url: "https://sub.wyzie.io/translate?id=tt1234567&target=Spanish",
          language: "es",
          display: "Spanish",
          source: "ai",
          format: "srt",
          ai: true,
          machine: true,
        },
      ],
      calls,
    ),
  );

  assert.equal(calls.length, 1);
  const [plain, machine, ai] = results;
  assert.equal(plain?.source, "wyzie");
  assert.equal(plain?.release, "The.Martian.2015.1080p.WEB-DL");
  assert.equal(plain?.downloads, 48213);
  assert.equal(plain?.rawFilename, "the.martian.2015.1080p.web-dl.srt");
  assert.equal(plain?.machineTranslated, false);
  assert.equal(machine?.machineTranslated, true);
  assert.equal(machine?.downloads, 7);
  // Wyzie marks its own AI translation rows as machine-translated too.
  assert.equal(ai?.lang, "es");
  assert.equal(ai?.machineTranslated, true);
});
