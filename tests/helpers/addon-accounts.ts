import { JSDOM } from "jsdom";

// The page comes first: the modules below listen to it as soon as they load. A test that draws
// has one already.
if (!("document" in globalThis)) {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    CustomEvent: dom.window.CustomEvent,
    StorageEvent: dom.window.StorageEvent,
  });
}
const { invalidateUserAddons } = await import("../../src/lib/addons.ts");
const { stremioSessionKey } = await import("../../src/lib/stremio-session.ts");
const { saveNuvioState } = await import("../../src/lib/nuvio/nuvio-client.ts");
const { readCachedNuvioAddons, writeCachedNuvioAddons } =
  await import("../../src/lib/nuvio/nuvio-sync.ts");

export const url = (id: string) => `https://${id}.example/manifest.json`;
const manifest = (id: string) => ({ id, name: id, types: ["movie"], resources: ["stream"] });
export const addon = (id: string) => ({ transportUrl: url(id), manifest: manifest(id) });

/** Somebody signed in to a Stremio account that holds the add-ons `held`. */
export function signedIn(...held: string[]) {
  localStorage.clear();
  invalidateUserAddons();
  const session = { authKey: "made-up", user: { _id: "u", email: "" } };
  localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({ activeId: "one", profiles: [{ id: "one", name: "One", isPrimary: true }] }),
  );
  localStorage.setItem(stremioSessionKey("one"), JSON.stringify(session));
  const account = {
    list: held.map(addon),
    ids: () => account.list.map((a) => a.manifest.id),
    /** What it answers in place of its list, once. */
    hiccup: null as null | (() => Response),
    takesChanges: true,
  };
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const address = String(input);
    const own = /^https:\/\/(.+)\.example\//.exec(address);
    if (own) return Response.json(manifest(own[1]));
    const hiccup = account.hiccup;
    account.hiccup = null;
    if (hiccup) return hiccup();
    if (address.endsWith("/addonCollectionSet")) {
      if (!account.takesChanges) return new Response("", { status: 503 });
      account.list = JSON.parse(String(init?.body)).addons;
      return Response.json({ result: { success: true } });
    }
    return Response.json({ result: { addons: account.list } });
  }) as typeof fetch;
  return account;
}

/** The same person on this PC, signed in nowhere. */
export function signedOut() {
  signedIn();
  localStorage.removeItem(stremioSessionKey("one"));
}

export const ACCOUNT = "11111111-1111-4111-8111-111111111111";

/** The same person has a Nuvio account too. */
export const withNuvio = () =>
  saveNuvioState({
    activeProfileIndex: 1,
    session: {
      access_token: "made-up",
      token_type: "bearer",
      expires_in: 3600,
      refresh_token: "made-up",
      user: { id: ACCOUNT, email: "" },
    },
    profiles: [{ profile_index: 1, name: "One", avatar_color_hex: "#1E88E5" }],
    lastSyncedAt: Date.now(),
  } as never);

type Item = { url: string; name: string; enabled: boolean; sort_order: number };

/** Somebody signed in to Nuvio: the account holds `held`, the copy on this PC only `known`. */
export function inNuvio(held: string[], known: string[]) {
  const account = signedIn();
  const items = (ids: string[]): Item[] =>
    ids.map((id, i) => ({ url: url(id), name: id, enabled: true, sort_order: i }));
  let list = items(held);
  localStorage.setItem("harbor.account-provider", "nuvio");
  withNuvio();
  writeCachedNuvioAddons(1, items(known));
  const others = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const address = String(input);
    if (/^https:\/\/(.+\.example|api\.strem\.io)\//.test(address)) return others(input, init);
    // Its other requests are not what is looked at here.
    const hiccup = address.includes("/rest/v1/addons?") && !init?.method ? account.hiccup : null;
    if (hiccup) {
      account.hiccup = null;
      return hiccup();
    }
    // The push takes the place of the whole list.
    if (address.includes("/rpc/sync_push_addons")) list = JSON.parse(String(init?.body)).p_addons;
    return Response.json(address.includes("/rest/v1/addons") ? list : []);
  }) as typeof fetch;
  const names = (of: Item[]) => of.map((a) => a.name + (a.enabled ? "" : " off"));
  return Object.assign(account, {
    ids: () => names(list),
    urls: () => list.map((a) => a.url),
    onThisPc: () => names(readCachedNuvioAddons(1)),
  });
}

export const settled = () => new Promise((done) => setTimeout(done, 20));

/** How an account can fail to give its list. */
export const hiccups: Record<string, () => Response> = {
  "an answer 503": () => new Response("", { status: 503 }),
  "no connection": () => {
    throw new TypeError("Failed to fetch");
  },
  "half an answer": () => new Response('{"result":{"addons":[{"tra'),
  "an error message": () => Response.json({ error: { message: "busy" } }),
};
