import { signedIn } from "./addon-accounts";
import { turns } from "./flaky-service";

type Item = { _id: string; _mtime: string; state: Record<string, unknown>; [key: string]: unknown };

/** Somebody signed in to a Stremio account whose library holds `held`. */
export function stremioLibrary(...held: Item[]) {
  signedIn();
  const others = globalThis.fetch;
  const library = {
    items: new Map(held.map((item) => [item._id, item])),
    /** false: no connection. */
    answers: true,
    /** true: what is read arrives late, as it was when it was asked for. */
    slowReads: false,
    /** The ids of the titles that were asked for, and how often something was written. */
    asked: [] as string[],
    writes: 0,
  };
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const address = String(input);
    if (!address.includes("/datastore")) return others(input, init);
    if (!library.answers) throw new TypeError("Failed to fetch");
    const { ids, changes } = JSON.parse(String(init?.body));
    if (address.endsWith("/datastorePut")) {
      library.writes += 1;
      for (const item of changes) library.items.set(item._id, structuredClone(item));
      return Response.json({ result: { success: true } });
    }
    const all = [...library.items.values()];
    if (ids) library.asked.push(...ids);
    const result = structuredClone(
      ids
        ? all.filter((item) => ids.includes(item._id))
        : all.map((item) => [item._id, Date.parse(item._mtime)]),
    );
    if (library.slowReads) await turns();
    return Response.json({ result });
  }) as typeof fetch;
  return library;
}
