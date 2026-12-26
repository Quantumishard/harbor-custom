import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});

const { STORAGE_KEY } = await import("../src/lib/settings/defaults.ts");
const { setTmdbLanguage } = await import("../src/lib/providers/tmdb/tmdb-client.ts");
const { aiPickTmdbTitle, aiTranslateOverview, aiTranslateTitles } =
  await import("../src/lib/metadata-ai-translation.ts");

const asked: string[] = [];
let slow: Promise<void> | null = null;
globalThis.fetch = (async (input: string | URL | Request) => {
  const text = new URL(String(input)).searchParams.get("q") ?? "";
  asked.push(text);
  if (slow) await slow;
  return Response.json([`ترجمة ${text}`]);
}) as typeof fetch;

function use(settings: Record<string, unknown>, language = "ar-SA") {
  store.set(STORAGE_KEY, JSON.stringify({ tmdbLanguage: language, ...settings }));
  setTmdbLanguage(language);
}

beforeEach(() => {
  asked.length = 0;
  slow = null;
});

test("nothing is sent anywhere until the switch is on", async () => {
  use({});
  assert.deepEqual(await aiTranslateTitles([{ text: "Arrival" }], "ar"), ["Arrival"]);
  use({ translateMissingText: true, translateTitles: false, translateDescriptions: false });
  assert.deepEqual(await aiTranslateTitles([{ text: "Arrival" }]), ["Arrival"]);
  assert.equal(await aiTranslateOverview("A ship lands."), "A ship lands.");
  use({ translateMissingText: true }, "");
  assert.deepEqual(await aiTranslateTitles([{ text: "Arrival" }]), ["Arrival"]);
  assert.deepEqual(asked, []);
});

test("missing titles are translated once and translated text is left alone", async () => {
  use({ translateMissingText: true });
  const titles = [{ text: "Dune" }, { text: "كثيب" }, { text: "Dune" }, { text: undefined }];
  const expected = ["ترجمة Dune", "كثيب", "ترجمة Dune", undefined];
  assert.deepEqual(await aiTranslateTitles(titles, "ar-SA"), expected);
  assert.deepEqual(await aiTranslateTitles(titles, "ar-SA"), expected);
  assert.deepEqual(asked, ["Dune"]);
  const english = { localized: "Heat", original: "Heat", translateTitles: true };
  assert.equal(await aiPickTmdbTitle({ ...english, targetLanguage: "ar" }), "ترجمة Heat");
});

test("a slow translator does not hold a page up, and its answer is kept", async () => {
  use({ translateMissingText: true });
  let release = () => {};
  slow = new Promise((resolve) => (release = resolve));
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const first = aiTranslateTitles([{ text: "Alien" }]);
    mock.timers.tick(20);
    await new Promise((resolve) => setImmediate(resolve));
    mock.timers.tick(1500);
    assert.deepEqual(await first, ["Alien"]);
  } finally {
    mock.timers.reset();
  }
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(await aiTranslateTitles([{ text: "Alien" }]), ["ترجمة Alien"]);
  assert.deepEqual(asked, ["Alien"]);
});
