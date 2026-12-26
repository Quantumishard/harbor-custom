import { fetchWatchedKeySet } from "@/lib/trakt/history";
import * as trakt from "@/lib/trakt/session";
import { fetchWatchedHistory, type SimklHistoryItem } from "@/lib/simkl/history";
import * as simkl from "@/lib/simkl/session";

type Service = "trakt" | "simkl";
type Lists = Partial<Record<Service, { account: string; ids: string[] }>>;

const STORAGE_KEY = "harbor.feed.external-watched.v2";
/** v1 did not say whose titles it held. */
const OLD_KEY = "harbor.feed.external-watched.v1";

// Both sign-ins serve every profile, so a list belongs to an account and not to a profile.
const SERVICES = {
  trakt: { sessions: trakt, watched: async () => fromTrakt(await fetchWatchedKeySet()) },
  simkl: { sessions: simkl, watched: async () => fromSimkl(await fetchWatchedHistory(400)) },
};
const NAMES: Service[] = ["trakt", "simkl"];

let lists: Lists | null = null;
let shown: { accounts: string; ids: Set<string> } | null = null;
let inflight: { accounts: string; run: Promise<void> } | null = null;
const listeners = new Set<() => void>();

/** Who is signed in there, `null` for nobody. The name of a new sign-in comes a moment later. */
function accountOf(service: Service): string | null {
  const session = SERVICES[service].sessions.getSession();
  return session && (session.username ?? "");
}

const accounts = () => JSON.stringify(NAMES.map(accountOf));

function stored<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function save(next: Lists) {
  lists = next;
  shown = null;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

function load(): Lists {
  lists ??= stored<Lists>(STORAGE_KEY) ?? {};
  const old = stored<string[]>(OLD_KEY);
  const first = old && NAMES.find(accountOf);
  if (first) {
    localStorage.removeItem(OLD_KEY);
    save({ ...lists, [first]: { account: accountOf(first), ids: old } });
  }
  return lists;
}

export function externalWatchedIds(): Set<string> {
  const now = accounts();
  if (shown?.accounts === now) return shown.ids;
  const kept = load();
  const ids = new Set<string>();
  for (const service of NAMES) {
    const list = kept[service];
    if (list && list.account === accountOf(service)) for (const id of list.ids) ids.add(id);
  }
  shown = { accounts: now, ids };
  return ids;
}

export function subscribeExternalWatched(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function onSession() {
  if (shown?.accounts === accounts()) return;
  for (const listener of listeners) listener();
  if (listeners.size > 0) void prewarmExternalWatched();
}
for (const service of NAMES) SERVICES[service].sessions.subscribeSession(onSession);

function addImdb(out: Set<string>, id?: string | null) {
  if (id && id.startsWith("tt")) out.add(id);
}
function addMovie(out: Set<string>, id?: number | string | null) {
  if (id != null && id !== "") out.add(`tmdb:movie:${id}`);
}
function addTv(out: Set<string>, id?: number | string | null) {
  if (id != null && id !== "") out.add(`tmdb:tv:${id}`);
}

function fromTrakt(keys: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const key of keys) {
    const parts = key.split(":");
    const movie = parts.length === 2;
    if (parts[0] === "imdb") addImdb(out, parts[1]);
    else if (parts[0] === "tmdb") (movie ? addMovie : addTv)(out, parts[1]);
  }
  return out;
}

function fromSimkl(items: SimklHistoryItem[]): Set<string> {
  const out = new Set<string>();
  for (const it of items) {
    addImdb(out, it.imdb);
    addImdb(out, it.showImdb);
    if (it.type === "movie") addMovie(out, it.tmdb);
    addTv(out, it.showTmdb);
  }
  return out;
}

/** Says whether something new came. */
async function renew(service: Service): Promise<boolean> {
  const account = accountOf(service);
  if (account === null) return false;
  const came = await SERVICES[service].watched().catch(() => null);
  if (!came || accountOf(service) !== account) return false;
  const kept = load();
  const before = kept[service]?.account === account ? kept[service].ids : [];
  // The services give their last entries only: what was seen longer ago is known from before.
  const ids = new Set([...before, ...came]);
  if (ids.size === before.length) return false;
  save({ ...kept, [service]: { account, ids: [...ids] } });
  return true;
}

export function prewarmExternalWatched(): Promise<void> {
  const asked = accounts();
  if (inflight?.accounts === asked) return inflight.run;
  const run = Promise.all(NAMES.map(renew))
    .then((news) => {
      if (news.includes(true)) for (const listener of listeners) listener();
    })
    .finally(() => {
      if (inflight?.run === run) inflight = null;
    });
  inflight = { accounts: asked, run };
  return run;
}
