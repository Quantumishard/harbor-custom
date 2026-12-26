import { mock } from "node:test";
import { recentFailures } from "../../src/lib/recent-failures.ts";
import { lruGet, lruSet } from "../../src/lib/cache.ts";
import "./same-turn.ts";

export type Reply = unknown;

/** What a service sends for `status` with no useful body. */
export const down = (status = 503) => new Response("", { status });
export const json = (body: unknown) => Response.json(body);

/**
 * A service that gives the listed replies in order and then keeps giving the last one. An `Error`
 * is thrown (no connection), a function is called with the address.
 */
export function flaky(...replies: Reply[]) {
  const asked: string[] = [];
  const fetch = async (url: unknown): Promise<any> => {
    const reply = replies[Math.min(asked.length, replies.length - 1)];
    asked.push(String(url));
    const value = typeof reply === "function" ? await reply(String(url)) : reply;
    if (value instanceof Error) throw value;
    return value instanceof Response ? value.clone() : value;
  };
  return { fetch, asked };
}

/**
 * Lets answers that are under way arrive: turns of the event loop, no real time. A `Response` takes
 * several of them. In a page: `await act(turns)`.
 */
export async function turns(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) await new Promise((done) => setImmediate(done));
}

const FRAME = 16;

type Clock = {
  mock: { timers: { enable: (options: object) => void; tick: (ms: number) => void } };
};

/** Date and the timers of a page stand still until the test moves them with `t.mock.timers.tick`. */
export function stopClock(t: Clock, window: object, now = 1_000): void {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now });
  Object.assign(window, {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  });
}

/** Stops the clock for a whole test file, and the pictures the page draws with it. */
export function stopPage(window: object): void {
  stopClock({ mock }, window, Date.UTC(2026, 0, 1));
  const frames = {
    requestAnimationFrame: (run: FrameRequestCallback) => setTimeout(() => run(Date.now()), FRAME),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
  };
  Object.assign(window, frames);
  Object.assign(globalThis, frames);
}

/** Moves the clock of `stopPage` on, a picture at a time: one timer may set the next. */
export async function pass(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= FRAME) {
    mock.timers.tick(Math.min(left, FRAME));
    await turns();
  }
}

/** The small modules most caches are built from, as they are. */
export const cacheParts = {
  "@/lib/cache": { lruGet, lruSet },
  "@/lib/recent-failures": { recentFailures },
  "@/lib/maintenance": { registerEvictable: () => {} },
  "@/lib/memory-profiler": { registerCache: () => {} },
};

/** More than the minute a failure counts for. */
export const LATER = 61_000;

/** A failure in each shape a request can fail in. */
export const FAILURES: [name: string, reply: Reply][] = [
  ["no connection", new Error("offline")],
  ["a 503", down()],
];

/**
 * A window with a disk (`localStorage`) and timers that run when the test says so, for modules
 * that write a moment after they change. Taken away again after the test.
 */
export function browser(
  t: { after: (fn: () => void) => void },
  disk: Record<string, unknown> = {},
) {
  const items = new Map(Object.entries(disk).map(([k, v]) => [k, JSON.stringify(v)]));
  const localStorage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
  let timers: (() => void)[] = [];
  const window = {
    localStorage,
    setTimeout: (fn: () => void) => timers.push(fn),
    clearTimeout: (id: number) => void (timers[id - 1] = () => {}),
    addEventListener: () => {},
  };
  const g = globalThis as Record<string, unknown>;
  const was = { window: g.window, localStorage: g.localStorage };
  Object.assign(g, { window, localStorage });
  t.after(() => Object.assign(g, was));
  return {
    disk: (key: string) => JSON.parse(items.get(key) ?? "null"),
    runTimers: () => {
      const due = timers;
      timers = [];
      for (const fn of due) fn();
    },
  };
}

/** A request scheduler that lets everything through at once. */
export const schedulerPart = {
  "@/lib/request-scheduler": {
    createRequestScheduler: () => ({
      schedule: (_key: string, task: () => Promise<unknown>) => task(),
      pauseFor: () => {},
    }),
  },
};
