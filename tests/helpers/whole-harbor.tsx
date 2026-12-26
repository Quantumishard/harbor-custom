import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { TestContext } from "node:test";
import type { Settings } from "../../src/lib/settings/types.ts";
import { signedIn } from "./addon-accounts.ts";
import { act, draw } from "./picker-dom.tsx";
import "./whole-page.tsx";
import { click, press, settle } from "./window-keys.tsx";

// What Harbor asks of a browser beyond what jsdom gives.
const drawsNothing = new Proxy({}, { get: () => () => ({ data: [] }) });
window.HTMLCanvasElement.prototype.getContext = (() => drawsNothing) as never;
document.elementFromPoint = () => null;
Object.assign(window, {
  scrollTo() {},
  IntersectionObserver: globalThis.IntersectionObserver,
  ResizeObserver: globalThis.ResizeObserver,
});
Object.assign(globalThis, { __APP_VERSION__: "0.0.0", self: window });
for (const name of Object.getOwnPropertyNames(window)) {
  if (name in globalThis) continue;
  const get = () => window[name as never];
  Object.defineProperty(globalThis, name, { configurable: true, get });
}

const { App } = await import("@/App");
// Harbor loads these when they are first shown, which takes longer than a test waits.
await Promise.all([
  import("@/views/player"),
  import("@/views/play-picker"),
  import("@/views/detail"),
]);

const SERIES = "tt0903747";
const EPISODES = [1, 2, 3].map((episode) => ({
  id: `${SERIES}:1:${episode}`,
  season: 1,
  episode,
  name: `Episode ${episode}`,
  released: "2008-01-20T00:00:00.000Z",
}));

/**
 * All of Harbor, as its window shows it, for somebody with one series and one add-on that brings
 * its sources when the test says so. `desktop` answers what Harbor asks of the PC. A child has a
 * profile of its own beside the one of a grown-up.
 */
export async function wholeHarbor(
  t: TestContext,
  desktop: Record<string, (asked?: unknown) => unknown>,
  settings: Partial<Settings> = {},
  { isChild = false } = {},
) {
  /** The questions for sources that are still open. Null is no connection. */
  const asked: ((found: boolean | null) => void)[] = [];
  localStorage.clear();
  signedIn("streams");
  if (isChild) {
    const kid = { age: 7, curfewMinutes: null, parentPinHash: null };
    const profiles = [
      { id: "parent", name: "Parent", isPrimary: true },
      { id: "one", name: "One", isPrimary: false, kid },
    ];
    localStorage.setItem("harbor.profiles.v1", JSON.stringify({ activeId: "one", profiles }));
  }
  const own = { instantPlay: true, profilePromptInterval: "never", ...settings };
  localStorage.setItem("harbor.settings.shared", JSON.stringify(own));
  localStorage.setItem("harbor.onboarding", JSON.stringify({ onboarded: true }));
  const account = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const address = String(input);
    const episode = /\/stream\/.*:1:(\d)\.json/.exec(address)?.[1];
    if (episode) {
      const title = `A.Series.S01E0${episode}.1080p.mp4`;
      const source = { name: "One", title, url: `https://films.example/${episode}.mp4` };
      return new Promise((done, fail) =>
        asked.push((found) => {
          if (found === null) fail(new TypeError("Failed to fetch"));
          else done(Response.json({ streams: found ? [source] : [] }));
        }),
      );
    }
    if (address.includes(`/meta/series/${SERIES}`))
      return Response.json({
        meta: { id: SERIES, type: "series", name: "A series", videos: EPISODES },
      });
    if (/api\.strem\.io|\.example\//.test(address)) return account(input, init);
    return Response.json({});
  }) as typeof fetch;
  const page = await draw(<App />);
  t.after(async () => {
    await page.unmount();
    // The next test would wait for the same answer.
    asked.splice(0).forEach((tell) => tell(null));
    Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  });
  await settle();
  // Only now: what starts with Harbor wants more of a PC than a test makes up.
  mockIPC((command, asked) => desktop[command]?.(asked) ?? null, { shouldMockEvents: true });
  mockWindows("main");
  const remote = async (detail: object) => {
    await act(() => window.dispatchEvent(new CustomEvent("harbor:remote-open", { detail })));
    await settle();
  };
  const title = { metaId: SERIES, metaType: "series", name: "A series" };
  const says = (event: object) => act(() => emit("mpv://event", event));
  const tells = async (properties: object) => {
    for (const [name, data] of Object.entries(properties))
      await says({ event: "property-change", name, data });
  };
  const answer = async (found: boolean) => {
    await act(() => asked.splice(0).forEach((tell) => tell(found)));
    await settle(1_000);
  };
  return {
    /** The phone remote plays an episode: Harbor looks for a source. */
    wants: (episode: number) => remote({ action: "playMeta", ...title, season: 1, episode }),
    opensTitle: () => remote({ action: "openMeta", ...title }),
    finds: () => answer(true),
    /** mpv has the film and plays it. */
    runs: async () => {
      await says({ event: "file-loaded" });
      await tells({ duration: 3_000, "time-pos": 5, pause: false });
      await says({ event: "playback-restart" });
      await settle(1_000);
    },
    ends: async () => {
      await tells({ "time-pos": 2_999.5, "eof-reached": true });
      await settle(1_000);
    },
    breaksOff: async () => {
      await tells({ "time-pos": 900 });
      await settle(1_000);
      await says({ event: "end-file", reason: "error" });
      await settle(1_000);
    },
    findsNothing: () => answer(false),
    isLooking: () => asked.length > 0,
    hasFilm: () => document.querySelector("[data-harbor-player]") !== null,
    /** Not while the film has a window of its own. */
    showsFilm: () => document.querySelector("[data-harbor-player]:not([data-detached])") !== null,
    has: (button: string) =>
      [...document.querySelectorAll("button")].some((b) => b.ariaLabel === button),
    press,
    click,
    text: () => document.body.textContent ?? "",
  };
}
