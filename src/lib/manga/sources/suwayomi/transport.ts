import { adultContentHidden } from "@/lib/addons-store/adult-filter";
import type { MangaSummary } from "@/lib/manga/types";
import {
  makeClient,
  makeServer,
  type SuwayomiClient,
  type SuwayomiServer,
  type SuwayomiSource,
} from "./model";
import { restSourceList, restSourceListOk, restSources } from "./rest";
import { gqlAvailable, gqlSources, SuwayomiServerError } from "./graphql";
import { registerSuwayomiSourceBase } from "./auth-registry";

export type ServerConfig = { baseUrl: string; auth?: { username: string; password: string } };

export type SuwayomiPage = { manga: MangaSummary[]; hasNextPage: boolean };

export type Transport = "rest" | "graphql";

export function configAuth(config: ServerConfig): string | undefined {
  return config.auth ? `${config.auth.username}:${config.auth.password}` : undefined;
}

export function configServer(config: ServerConfig): SuwayomiServer {
  return makeServer(config.baseUrl, configAuth(config));
}

export function configClient(config: ServerConfig): SuwayomiClient {
  return makeClient(configServer(config));
}

const transportCache = new Map<string, Promise<Transport>>();
const sourceCache = new Map<string, Map<string, SuwayomiSource>>();

export function clearLoadedSources(base: string): void {
  sourceCache.delete(base.replace(/\/+$/, ""));
}

export function pickTransport(client: SuwayomiClient): Promise<Transport> {
  const base = client.server.base;
  const cached = transportCache.get(base);
  if (cached) return cached;
  const p = (async (): Promise<Transport> => {
    const restList = await restSourceList(client);
    if (restList && restList.length > 0) return "rest";
    if (await gqlAvailable(client)) return "graphql";
    if (restList) return "rest";
    transportCache.delete(base);
    return "rest";
  })();
  transportCache.set(base, p);
  return p;
}

export function setTransport(base: string, t: Transport): void {
  transportCache.set(base, Promise.resolve(t));
}

export async function withTransportFallback<T>(
  client: SuwayomiClient,
  run: (t: Transport) => Promise<T>,
  preferred?: Transport,
): Promise<T> {
  const first = preferred ?? (await pickTransport(client));
  try {
    return await run(first);
  } catch (err) {
    // The server understood and refused this mutation. A transport retry can
    // hide its explanation or repeat an action with an uncertain outcome.
    if (err instanceof SuwayomiServerError) throw err;
    const alt: Transport = first === "rest" ? "graphql" : "rest";
    const altOk = alt === "rest" ? await restSourceListOk(client) : await gqlAvailable(client);
    if (!altOk) throw err;
    setTransport(client.server.base, alt);
    return run(alt);
  }
}

export async function loadSources(client: SuwayomiClient, t: Transport): Promise<SuwayomiSource[]> {
  const list = await withTransportFallback(
    client,
    (transport) => (transport === "rest" ? restSources(client) : gqlSources(client)),
    t,
  );
  if (list.length) sourceCache.set(client.server.base, new Map(list.map((s) => [s.id, s])));
  for (const s of list) registerSuwayomiSourceBase(s.id, client.server.base);
  return list;
}

export function visibleSuwayomiSources(sources: SuwayomiSource[]): SuwayomiSource[] {
  return adultContentHidden() ? sources.filter((source) => !source.isNsfw) : sources;
}

export async function suwayomiSourceFilter(
  client: SuwayomiClient,
  sourceIds: string[],
): Promise<(id: string) => boolean> {
  if (!adultContentHidden()) return () => true;
  const cached = sourceCache.get(client.server.base);
  if (sourceIds.some((id) => id && id !== "0" && !cached?.has(id))) {
    try {
      await loadSources(client, await pickTransport(client));
    } catch {
      // Only sources verified by a previous successful listing may still run.
    }
  }
  const sources = sourceCache.get(client.server.base);
  return (id) => {
    const source = sources?.get(id);
    // Older saved references have no source ID. Suwayomi reserves 0 for local files.
    return !id || (source ? !source.isNsfw : id === "0");
  };
}

export async function suwayomiSourceHidden(
  client: SuwayomiClient,
  sourceId: string,
): Promise<boolean> {
  const allowed = await suwayomiSourceFilter(client, [sourceId]);
  return !allowed(sourceId);
}

export async function sourceLang(
  client: SuwayomiClient,
  t: Transport,
  sourceId: string,
): Promise<string> {
  let map = sourceCache.get(client.server.base);
  if (!map) {
    await loadSources(client, t);
    map = sourceCache.get(client.server.base);
  }
  return map?.get(sourceId)?.lang ?? "en";
}
