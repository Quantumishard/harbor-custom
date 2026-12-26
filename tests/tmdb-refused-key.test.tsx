import assert from "node:assert/strict";
import test from "node:test";
import type { ReactNode } from "react";
import "./_localstorage-stub.ts";
import "./_indexeddb-stub.ts";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { get } from "../src/lib/providers/tmdb/tmdb-client.ts";
import * as refusedKeys from "../src/lib/providers/tmdb/refused-key.ts";
import { useStateOf } from "../src/lib/use-state-of.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const { isKeyRefused, noteTmdbAnswer, subscribeRefusedKeys } = refusedKeys;
const INVALID = JSON.stringify({ status_code: 7, status_message: "Invalid API key" });
const answers = (status: number, body: string) => {
  globalThis.fetch = (async () => new Response(body, { status })) as typeof fetch;
};
let asked = 0;
/** One question to TMDB; a new address each time, so nothing comes out of a store. */
const ask = (key: string) => get(key, `test/${++asked}`);

test("the client remembers a key TMDB does not accept, until that key works", async () => {
  const usual = globalThis.fetch;
  let told = 0;
  const off = subscribeRefusedKeys(() => (told += 1));
  try {
    answers(401, INVALID);
    assert.equal(await ask("bad"), null);
    assert.equal(await ask("bad"), null);
    assert.deepEqual([isKeyRefused("bad"), isKeyRefused("other"), told], [true, false, 1]);
    answers(500, "");
    noteTmdbAnswer("bad", 500, "");
    assert.equal(isKeyRefused("bad"), true, "a server in trouble says nothing about the key");
    answers(200, "{}");
    await ask("other");
    assert.deepEqual([isKeyRefused("bad"), told], [true, 1], "another key proves nothing");
    await ask("bad");
    assert.deepEqual([isKeyRefused("bad"), told], [false, 2]);
    off();
    answers(401, INVALID);
    await ask("bad");
    assert.deepEqual([isKeyRefused("bad"), told], [true, 2], "who left is not told");
  } finally {
    off();
    globalThis.fetch = usual;
  }
});

test("only a 401 about the key itself counts", () => {
  const cases: [number, string, boolean][] = [
    [401, INVALID, true],
    [401, JSON.stringify({ status_code: 10 }), true],
    [401, JSON.stringify({ status_code: 3 }), false],
    [401, "<html>a proxy in between</html>", false],
    [401, "null", false],
    [403, INVALID, false],
    [429, JSON.stringify({ status_code: 25 }), false],
  ];
  for (const [i, [status, body, refused]] of cases.entries()) {
    noteTmdbAnswer(`k${i}`, status, body);
    assert.equal(isKeyRefused(`k${i}`), refused, `${status} ${body}`);
  }
  assert.equal(isKeyRefused(""), false);
});

const REFUSED = "refused";
const GOOD = "good";

function nudge(key: string, dismissed: Set<string>, onboarded = true) {
  const settings = { settings: { ...DEFAULT, tmdbKey: key } };
  const page = evaluateModule("src/lib/tmdb-page-settings.ts", {
    "@/lib/settings": { useSettings: () => settings },
    "@/lib/providers/tmdb/refused-key": refusedKeys,
  });
  return evaluateModule("src/components/nudge.tsx", {
    "lucide-react": { ArrowRight: () => null, X: () => null },
    "@/assets/addon-logos/tmdb.png": { default: "" },
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/onboarding": {
      useOnboarding: () => ({
        onboarded,
        isDismissed: (k: string) => dismissed.has(k),
        dismiss: (k: string) => dismissed.add(k),
      }),
    },
    "@/lib/settings": { useSettings: () => settings },
    "@/lib/tmdb-page-settings": page,
    "@/lib/view": { useView: () => ({ openSettings: () => {} }) },
  }).TmdbNudge;
}

test("the card for a missing key and the card for a refused one are closed each for itself", async () => {
  noteTmdbAnswer(REFUSED, 401, INVALID);
  await withDomPage(async ({ document, render, act }) => {
    const closed = new Set<string>();
    const card = async (key: string) => {
      const Card = nudge(key, closed);
      await render(<Card />);
      return document.querySelector("p")?.textContent ?? null;
    };
    const close = () => act(() => (document.querySelectorAll("button")[1] as HTMLElement).click());

    const missing = await card("");
    assert.ok(missing);
    await close();
    assert.equal(await card(""), null);
    const refused = await card(REFUSED);
    assert.ok(refused, "who closed the first card still sees this one");
    assert.notEqual(refused, missing);
    await close();
    assert.equal(await card(REFUSED), null, "and once is enough");
    closed.clear();
    assert.equal(await card(GOOD), null);
  });
});

test("nobody is asked for a key on the page that setup shows beside it", async () => {
  await withDomPage(async ({ document, render }) => {
    const Card = nudge("", new Set(), false);
    await render(<Card />);
    assert.equal(document.querySelectorAll("p").length, 0);
  });
});

// Stands for everything a page asks for: can be called, read and walked through.
const anything: any = new Proxy(function () {}, {
  get: (_all, key) => {
    if (key === Symbol.iterator) return () => [][Symbol.iterator]();
    if (key === Symbol.toPrimitive) return () => "";
    if (key === "length" || key === "size") return 0;
    return anything;
  },
  apply: () => anything,
  construct: () => anything,
});

const Children = ({ children }: { children: ReactNode }) => children;

/** Opens a page and says which keys it handed on, and whether the card stands on it. */
async function opened(file: string, name: string, key: string) {
  const handed = new Set<unknown>();
  let card = false;
  const settings = { settings: { ...DEFAULT, tmdbKey: key } };
  const known: Record<string, unknown> = {
    "@/lib/settings": { useSettings: () => settings },
    "@/lib/tmdb-page-settings": evaluateModule("src/lib/tmdb-page-settings.ts", {
      "@/lib/settings": { useSettings: () => settings },
      "@/lib/providers/tmdb/refused-key": refusedKeys,
    }),
    "@/components/nudge": { TmdbNudge: () => ((card = true), null) },
    "@/lib/i18n": { useT: () => (text: string) => text, t: (text: string) => text },
    "@/lib/use-state-of": { useStateOf },
  };
  const rest = new Proxy(
    {},
    {
      has: () => true,
      get: (_all, key) => {
        if (key === "__esModule") return true;
        if (/^[A-Z]/.test(String(key))) return Object.assign(() => null, { Provider: Children });
        if (String(key).endsWith("Cached")) return () => undefined;
        return (...args: unknown[]) => {
          for (const arg of args) if (arg === REFUSED || arg === GOOD) handed.add(arg);
          return anything;
        };
      },
    },
  );
  const mocks = new Proxy(known, { has: () => true, get: (all, k: string) => all[k] ?? rest });
  await withDomPage(async ({ render }) => {
    const Page = evaluateModule(file, mocks)[name];
    await render(<Page active personId={7} />);
  });
  return { handed: [...handed], card };
}

const PAGES: [string, string, boolean][] = [
  ["src/views/movies.tsx", "Movies", true],
  ["src/views/shows.tsx", "Shows", true],
  ["src/views/kids.tsx", "Kids", true],
  ["src/views/person.tsx", "PersonView", true],
  ["src/views/discover.tsx", "DiscoverView", false],
];
for (const [file, name, hasCard] of PAGES) {
  test(`${name} with a refused key is the page without a key, and nothing is stored`, async () => {
    noteTmdbAnswer(REFUSED, 401, INVALID);
    assert.deepEqual(await opened(file, name, REFUSED), { handed: [], card: hasCard });
    assert.deepEqual(await opened(file, name, GOOD), { handed: [GOOD], card: false });
  });
}
