import type { TestContext } from "node:test";
import { createElement } from "react";
import { stopClock, turns } from "./flaky-service.ts";
import { act } from "./picker-dom.tsx";

const { createRoot } = await import("react-dom/client");
const { applyAuthResult, reloadSession } = await import("../../src/lib/theme-auth.ts");
export const { rate, unrate } = await import("../../src/lib/ratings/actions.ts");
export const { getRating, readRatings } = await import("../../src/lib/ratings/store.ts");
const { importRatingsBulk } = await import("../../src/lib/ratings/import/bulk.ts");
const { useRatingsSync } = await import("../../src/lib/social/use-ratings-sync.ts");

export const target = { itemKey: "tt1", mediaType: "movie" as const, title: "One" };
export const other = { ...target, itemKey: "tt2", title: "Two" };
const START = Date.UTC(2026, 0, 1);
export const HOUR = 3_600_000;

type Row = { itemKey: string; score: number; review: string; spoiler: boolean; at: string };
type Person = "anna" | "ben";

/**
 * Harbor accounts that keep ratings. A rating that arrives takes the place of the whole old one.
 * The clock stands still, and the one of this PC runs an hour ahead of theirs. `answers` false: no
 * connection. `page`: in place of so many answers comes a page of the network. `late`: the next change
 * arrives only after it. `slow`: the account's list as it is now gets here only after it. `search`:
 * other services answer only after it, and know nothing. `sent`: every rating that arrived.
 */
function ratingServer(t?: TestContext) {
  if (t) stopClock(t, window, START);
  localStorage.clear();
  const accounts = new Map<string, Map<string, Row>>();
  const of = (who: string) => {
    if (!accounts.has(who)) accounts.set(who, new Map());
    return accounts.get(who)!;
  };
  const state = {
    answers: true,
    page: 0,
    late: null as Promise<void> | null,
    slow: null as Promise<void> | null,
    search: null as Promise<void> | null,
    sent: [] as string[],
  };
  const keep = (who: string, sent: Partial<Row> & { itemKey: string; score: number }) => {
    const at = new Date(Date.now() - HOUR).toISOString();
    const row = { spoiler: false, review: "", ...sent, at };
    of(who).set(row.itemKey, row);
    return row;
  };
  const take = (who: string, sent: Row) => {
    state.sent.push([who, sent.itemKey, sent.score, sent.review].filter(Boolean).join(" "));
    return keep(who, sent);
  };
  const refused = (review?: string) => !!review?.includes("blocked");
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (!state.answers) throw new TypeError("Failed to fetch");
    if (state.page > 0) {
      state.page -= 1;
      return new Response("<html>Sign in to the network</html>");
    }
    const who = new Headers(init?.headers).get("Authorization")?.replace("Bearer ", "");
    if (!who) {
      await state.search;
      return Response.json({}, { status: 404 });
    }
    const path = String(input);
    const ratings = [...of(who).values()];
    if (path.endsWith("/ratings/me")) {
      const list = Response.json({ ratings });
      await state.slow;
      return list;
    }
    if (path.endsWith(`/u/${who}/ratings`))
      return Response.json({ items: ratings, counts: { total: ratings.length }, avg: 0 });
    const body = JSON.parse(String(init?.body));
    const { late } = state;
    state.late = null;
    await late;
    if (path.endsWith("/ratings/bulk")) {
      // Of many at once the account does not say which review it left out.
      for (const row of body.items)
        take(who, { ...row, review: refused(row.review) ? "" : row.review });
      return Response.json({ written: body.items.length, failed: [] });
    }
    if (path.endsWith("/ratings/delete")) {
      of(who).delete(body.itemKey);
      return Response.json({ ok: true });
    }
    if (refused(body.review)) return Response.json({ error: "blocked_text" }, { status: 400 });
    return Response.json(take(who, body));
  }) as typeof fetch;
  return {
    state,
    keep,
    /** The person took it back on another device. */
    forget: (who: string, itemKey: string) => of(who).delete(itemKey),
    /** Score, review and spoiler mark, as the account has them. */
    account: (who: string, itemKey = target.itemKey) => {
      const row = of(who).get(itemKey);
      return row && [row.score, row.review || "", !!row.spoiler];
    },
    /** The same on this PC, for whoever is open. */
    here: (itemKey = target.itemKey) => {
      const mine = getRating(itemKey);
      return mine ? [mine.score, mine.review || "", !!mine.spoiler] : undefined;
    },
  };
}

/** One person, who has a Harbor account. A page whose clock stands still already leaves `t` out. */
export function oneAccount(t?: TestContext) {
  const server = ratingServer(t);
  reloadSession(true);
  applyAuthResult({ token: "me", user: { id: "me", username: "me", handle: "me" } } as never);
  return {
    ...server,
    /** There and on this PC. */
    both: (itemKey?: string) => [server.account("me", itemKey), server.here(itemKey)],
    elsewhere: (row: Partial<Row> & { score: number }) => server.keep("me", { ...target, ...row }),
  };
}

/**
 * Anna and Ben on one PC, each with a Harbor account of their own unless `accounts` says otherwise.
 * Ben's profile shares the settings of the first one, as a new profile does. `stored`: what the last
 * version of Harbor left behind.
 */
export function twoPeople(
  t?: TestContext,
  {
    ownSettings = false,
    accounts = { anna: "anna", ben: "ben" } as Partial<Record<Person, string>>,
    stored = {} as Record<string, object>,
  } = {},
) {
  const server = ratingServer(t);
  const profiles = [
    { id: "p-anna", name: "Anna", isPrimary: true, settingsLinked: true },
    { id: "p-ben", name: "Ben", isPrimary: false, settingsLinked: !ownSettings },
  ];
  /** Whoever is chosen in the list of people, as `selectProfile` does it. */
  const open = (who: Person) => {
    const activeId = `p-${who}`;
    localStorage.setItem("harbor.profiles.v1", JSON.stringify({ profiles, activeId }));
    window.dispatchEvent(
      new CustomEvent("harbor:active-profile-changed", { detail: { id: activeId } }),
    );
  };
  for (const [key, value] of Object.entries(stored))
    localStorage.setItem(key, JSON.stringify(value));
  for (const [who, id] of Object.entries(accounts))
    localStorage.setItem(
      `harbor.theme-session.p-${who}`,
      JSON.stringify({ token: id, user: { id, username: id, handle: id } }),
    );
  open("anna");
  return { ...server, open };
}

/** Ratings are brought in from elsewhere. The pauses between the requests pass at once. */
export async function bringIn(
  t: TestContext,
  items: Parameters<typeof importRatingsBulk>[0],
  cancel?: AbortController,
) {
  let over = false;
  const report = () => cancel?.abort();
  const result = importRatingsBulk(items, report, cancel?.signal).finally(() => (over = true));
  for (let i = 0; i < 60 && !over; i += 1) {
    await turns();
    t.mock.timers.tick(1_000);
  }
  return result;
}

/** Harbor runs for some seconds: the ratings of the account and of this PC are matched. */
export async function harborRuns(t: TestContext, meanwhile = async () => {}, seconds = 5) {
  const root = createRoot(document.getElementById("root")!);
  const Sync = () => {
    useRatingsSync();
    return null;
  };
  await act(() => root.render(createElement(Sync)));
  await turns();
  await meanwhile();
  for (let i = 0; i < seconds; i += 1) {
    t.mock.timers.tick(1_000);
    await turns();
  }
  await act(() => root.unmount());
}
