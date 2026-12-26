import { safeFetchWithTimeout } from "../../safe-fetch";
import { stationPath, stations, type RadioSearch } from "./stations";

const cache = new Map<string, { expires: number; rows: unknown[] }>();

export async function directory(path: string, request = safeFetchWithTimeout): Promise<unknown[]> {
  const cached = cache.get(path);
  if (cached && cached.expires > Date.now()) return cached.rows;
  for (const mirror of ["de1", "fi1"]) {
    try {
      const response = await request(
        `https://${mirror}.api.radio-browser.info/json/${path}`,
        {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          headers: { "User-Agent": "HarborMusic/1.0" },
          signal: AbortSignal.timeout(6000),
        },
        6000,
      );
      if (!response.ok) continue;
      const rows: unknown = await response.json();
      if (!Array.isArray(rows)) continue;
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(path, { expires: Date.now() + 180_000, rows });
      return rows;
    } catch {
      // A mirror can time out or return a non-JSON maintenance page.
    }
  }
  throw new Error("music.error.search");
}

export async function searchStations(filters: RadioSearch) {
  return stations(await directory(stationPath(filters)));
}

export async function radioFilters(kind: "countries" | "tags") {
  const order = kind === "tags" ? "&order=stationcount&reverse=true&limit=200" : "";
  const rows = await directory(`${kind}?hidebroken=true${order}`);
  const names = rows.flatMap((row) =>
    row && typeof row === "object" && "name" in row && typeof row.name === "string"
      ? [row.name.trim()]
      : [],
  );
  return [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}
