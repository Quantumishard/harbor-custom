import { collectRedactionValues } from "@/lib/diagnostics/collect-runtime";

let known: { at: number; values: string[] } = { at: 0, values: [] };

function credentials(): string[] {
  if (Date.now() - known.at > 60_000) known = { at: Date.now(), values: collectRedactionValues() };
  return known.values;
}

/**
 * An image address another device can use and the account may hold. Poster services put the user's
 * key in the address, and a manga server's address is on the home network, so those stay here and
 * the other device finds its own artwork.
 */
export function portableImage(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 600) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search) return undefined;
  if (/ratingposterdb|top-?posters|openposterdb/i.test(url.hostname)) return undefined;
  if (!/\.[a-z]{2,}$/i.test(url.hostname) || /\.(local|lan|home|internal)$/i.test(url.hostname)) {
    return undefined;
  }
  if (credentials().some((secret) => secret.length >= 6 && value.includes(secret))) {
    return undefined;
  }
  return value;
}
