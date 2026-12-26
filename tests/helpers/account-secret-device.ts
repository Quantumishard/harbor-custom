import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { loadSource } from "./load-source.ts";
import { PAID_FIELDS } from "../../src/lib/settings-sync/scopes.ts";

type Data = Record<string, any>;
const require = createRequire(import.meta.url);
const secret = "stremio/sessions";
const paid = "paid-keys";
const user = (authKey: string) => ({ _id: authKey.split("-")[0] });
const ok = (value: unknown) => Response.json(value);
const failure = (status: number) => new Response(null, { status });

// The same devices can run against the mounted server handlers in the adjacent checkout.
function server() {
  const routes = new Map();
  const locks = new Map();
  // The mounted identity router shares rate-limit buckets across test households.
  const account = { id: randomUUID() };
  const router = { post: (path: string, fn: unknown) => routes.set(path, fn), get() {} };
  const log: Data[] = [];
  if (process.env.HARBOR_SECRET_ROUTER) {
    process.env.HARBOR_AUTHKEY_SECRET = randomUUID();
    require(process.env.HARBOR_SECRET_ROUTER)(
      {
        express: { Router: () => router },
        now: Date.now,
        userById: () => account,
        sessionFromReq: (r: Data) => r.session,
        store: {
          canAcceptWrites: () => true,
          flush: async () => {},
          save() {},
          withKey(key: string, fn: () => unknown) {
            const task = (locks.get(key) ?? Promise.resolve()).then(fn);
            locks.set(key, task);
            return task;
          },
        },
      },
      undefined,
      async (key: string) => ({ status: 200, body: { result: user(key) } }),
    );
  }
  const rows: Record<string, Map<string, Data>> = {
    [secret]: new Map(),
    trackers: new Map(),
    [paid]: new Map(),
  };
  const leases = new Map();
  let revision = 0,
    signIns = true,
    keys = false;
  async function post(session: object, path: string, init: RequestInit) {
    const body = JSON.parse(String(init.body));
    const headers = Object.fromEntries(new Headers(init.headers));
    const action = path.slice(path.lastIndexOf("/") + 1);
    const group = path.slice(0, -action.length - 1);
    log.push({ session, group, action, body, method: init.method, cache: init.cache });
    if (routes.size) {
      let status = 200,
        response!: Response;
      const res = {
        set() {},
        status(n: number) {
          status = n;
          return this;
        },
        json(value: object) {
          response = Response.json(value, { status });
        },
      };
      await routes.get("/identity/api/" + path)({ session, ip: account.id, body, headers }, res);
      return response;
    }
    const { profile, service } = body;
    const key = profile + ":" + service;
    const store = rows[group];
    const old = store.get(key);
    const on = group === paid ? keys : signIns;
    if (action === "switch") {
      if (group === paid) keys = body.on;
      else signIns = body.on;
      if (!body.on) {
        store.clear();
        if (group === secret) rows.trackers.clear();
      }
      return ok({ on: body.on });
    }
    if (action === "read")
      return ok({ on, [group === paid ? "profiles" : "sessions"]: [...store.values()] });
    if (!on) return failure(409);
    if (action === "remove") {
      if (
        headers["if-match"] &&
        headers["if-match"] !== '"' + (old?.revision ?? old?.savedAt) + '"'
      )
        return failure(412);
      store.delete(key);
      return ok({ ok: true });
    }
    if (action === "claim") {
      if (old?.revision !== body.revision) return failure(412);
      if (leases.has(key)) return failure(409);
      const lease = randomUUID();
      leases.set(key, lease);
      return ok({ lease });
    }
    if (action === "release") {
      if (leases.get(key) === body.lease) leases.delete(key);
      return ok({ ok: true });
    }
    revision++;
    if (group === paid) {
      const fields = { ...old?.fields };
      for (const [name, edit] of Object.entries(body.fields as Record<string, Data>)) {
        if ((fields[name]?.revision ?? 0) !== edit.revision) return failure(412);
        fields[name] = { value: edit.value, revision };
      }
      store.set(key, { profile, fields });
    } else if (group === secret) {
      if (!body.onlyIfEmpty || !old)
        store.set(key, {
          profile,
          authKey: body.authKey,
          userId: user(body.authKey)._id,
          savedAt: revision,
        });
    } else {
      if (body.revision !== null && body.revision !== (old?.revision ?? 0)) return failure(412);
      store.set(key, { profile, service, revision, session: body.session, savedAt: revision });
      leases.delete(key);
    }
    return ok({ revision });
  }
  return { log, post, userId: account.id };
}

const clock = new Map<number, () => Promise<void>>();
let index = 0;
const delays: number[] = [];
const events = Object.assign(new EventTarget(), {
  setTimeout(fn: () => Promise<void>, delay: number) {
    delays.push(delay);
    clock.set(++index, fn);
    return index;
  },
  clearTimeout(n: number) {
    clock.delete(n);
  },
});
async function tick() {
  const tasks = [...clock.values()];
  clock.clear();
  await Promise.all(tasks.map((fn) => fn()));
}

class Refusal extends Error {}
const accountFile = (name: string, imports: Data): Data =>
  loadSource("src/lib/account/" + name + ".ts", imports);

function device(host: ReturnType<typeof server>, name: string) {
  const state = {
    account: "home",
    enabled: true,
    nuvio: false,
    loaded: true,
    refused: new Set<string>(),
    unavailable: false,
    status: 0,
    confirm: true,
    asked: 0,
    failSave: false,
    failRemove: false,
    lookups: 0,
    afterRead: () => {},
    removed: [] as Data[],
  };
  const main = name + "1",
    child = name + "2";
  let primary = main;
  const people = [
    { id: main, shareStremioWith: null, settingsLinked: false },
    { id: child, shareStremioWith: main, settingsLinked: false },
  ];
  const ids: Data = { [main]: "s_one", [child]: "s_two" };
  const session = { id: name, userId: host.userId };
  const privateIds = new Set();
  const notes = new Map<string, string>();
  const local: Data = {};
  const settings = Object.fromEntries(
    people.map(({ id }) => [id, { rdKey: "", tvdbPin: "" }]),
  ) as Data;
  const stores: Data = {};
  const modules: Data = {};
  for (const service of ["trakt", "mal", "anilist", "simkl"]) {
    let current: Data | null = null;
    let listener: ((edited: boolean) => void) | undefined;
    const store = {
      getSession: () => current,
      setSession(next: Data | null, edited = true) {
        current = next;
        listener?.(edited);
      },
      subscribeSession(fn: typeof listener) {
        listener = fn;
        return () => {
          listener = undefined;
        };
      },
    };
    stores[service] = store;
    modules["@/lib/" + service + "/session"] = store;
  }
  const subscribe = () => () => {};
  const api = {
    activeProfileId: () => main,
    stremioProfileId: () => main,
    primaryProfileId: () => primary,
    isNuvioProviderActive: () => state.nuvio,
  };
  const auth = {
    currentAuthor: () => ({ id: state.account }),
    primaryAccountId: () => state.account,
    harborAccountOf: () => state.account,
    subscribeAuthor: subscribe,
    captureSessionScope: () => {
      const first = state.account;
      return () => state.account === first;
    },
  };
  const lookup = async (key: string) => {
    state.lookups++;
    if (state.unavailable) throw new Error("offline");
    if (state.refused.has(key)) throw new Refusal();
    return user(key);
  };
  const transport = async (url: string, init: RequestInit) => {
    if (state.failRemove && url.endsWith("/remove")) return failure(503);
    if (state.status || (state.failSave && url.endsWith("/save")))
      return failure(state.status || 503);
    const response = await host.post(session, url.split("/identity/api/")[1], init);
    if (url.endsWith("/read")) state.afterRead();
    return response;
  };
  Object.assign(modules, {
    react: { useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get() },
    "@/lib/active-profile-id": api,
    "@/lib/theme-auth": auth,
    "@/lib/config/endpoints": { HARBOR_API_BASE: "" },
    "@/lib/safe-fetch": { safeFetch: transport },
    "./authenticated-fetch": { authenticatedFetch: transport },
    "@/lib/profile-sync/revs": { boundAccount: () => state.account },
    "@/lib/profile-sync/preference": {
      syncEnabled: () => state.enabled,
      subscribeSyncEnabled: subscribe,
    },
    "@/lib/profile-sync/roster-section": { tombstones: () => state.removed },
    "@/lib/profile-sync/roster-store": { readLocalRoster: () => people },
    "@/lib/profile-sync/status": { subscribeSyncStatus: subscribe, getSyncStatus: () => ({}) },
    "@/lib/profile-sync/id-map": { syncIdFor: (id: string) => ids[id] },
    "@/lib/settings-sync/scopes": { PAID_FIELDS },
    "@/lib/settings-sync/synced-keys": { keysArePrivate: (id: string) => privateIds.has(id) },
    "@/lib/secret-store": {
      SYNC_BASE_KEYS_PREFIX: "notes",
      getSecret: (key: string) => notes.get(key),
      setSecret: (key: string, value: string) => notes.set(key, value),
      flushSecrets: async () => {},
      secretsSettled: () => state.loaded,
      secretsInNativeStore: () => false,
    },
    "@/lib/layout-sync/owner": {
      ownsSettings: (id: string) => !people[0].settingsLinked || id === primary,
    },
    "@/lib/layout-sync/store": {
      readSettingsFor: (id: string) => settings[id],
      writeSettingsFor: (id: string, patch: object) => !!Object.assign(settings[id], patch),
    },
    "@/lib/confirm-action": {
      confirmAction: async () => {
        state.asked++;
        return state.confirm;
      },
    },
    "@/lib/i18n": { t: (k: string) => k },
    "@/lib/auth": {
      readProfileSession: (id: string) => local[id] ?? null,
      changeSession: (id: string, next: Data) => {
        local[id] = next;
      },
      ownerOf: lookup,
    },
    "@/lib/stremio": { StremioRefusal: Refusal, getUser: lookup },
    "@/lib/mal/auth": { configureRefresh: () => {} },
    "@/lib/trakt/client": { configureRefresh: () => {} },
  });
  for (const file of [
    "secret-edits",
    "secret-api",
    "paid-keys",
    "tracker-sessions",
    "stremio-sessions",
  ])
    modules["./" + file] = accountFile(file, modules);
  const sync = accountFile("secret-sync", modules);
  const start = () =>
    sync.startSecretSync((id: string) => {
      people.find((p) => p.id === id)!.shareStremioWith = null;
    });
  let stop = start();
  const edit = modules["./secret-edits"];
  return {
    main,
    child,
    privateIds,
    local,
    notes,
    people,
    state,
    stores,
    sync,
    settings: settings[main],
    linkSettings() {
      settings[child] = settings[main];
      for (const person of people) person.settingsLinked = true;
    },
    promoteChild() {
      primary = child;
    },
    restart() {
      stop();
      stop = start();
    },
    stop: () => stop(),
    signIn(key: string, id = main, setup = false) {
      local[id] = { authKey: key, user: user(key) };
      edit.noteSignIn(id, "stremio", true, undefined, setup);
    },
    signOut() {
      delete local[main];
      edit.noteSignIn(main, "stremio", false);
    },
    change(value: string) {
      settings[main].rdKey = value;
      edit.notePaidEdits(main, main, { rdKey: value });
    },
    renew(service: string, exchange: () => Promise<unknown>) {
      const store = stores[service];
      const current = store.getSession();
      return modules["./tracker-sessions"].renewal(service)(
        current,
        () => current === store.getSession(),
        exchange,
        (s: Data) => {
          store.setSession(s, false);
          return s;
        },
      );
    },
  };
}

function home(t: { after: (fn: () => void) => void }) {
  delays.length = 0;
  const before = globalThis.window;
  Object.assign(globalThis, { window: events });
  const account = server();
  const pc = device(account, "pc"),
    tv = device(account, "tv");
  t.after(() => {
    pc.stop();
    tv.stop();
    clock.clear();
    Object.assign(globalThis, { window: before });
  });
  return { pc, tv, log: account.log, delays };
}
const pull = async () => {
  events.dispatchEvent(new Event("online"));
  await tick();
};
function grant(service: string, id = "first") {
  const common = { accessToken: id, refreshToken: id, createdAt: 100 };
  return service === "mal"
    ? { ...common, userName: "one", expiresAt: 200 }
    : { ...common, username: "one", expiresIn: 200 };
}

export { grant, home, paid, pull, secret, tick, user };
