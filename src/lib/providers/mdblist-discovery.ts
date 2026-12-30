import { safeFetch } from "@/lib/safe-fetch";
import type { GroupList } from "@/lib/library-groups";

export type DirectoryList = GroupList & {
  author: string;
  description: string;
  count?: number;
  media: string;
};

export function parseDirectory(data: unknown): DirectoryList[] {
  if (!Array.isArray(data)) throw new Error("Invalid MDBList response");
  const seen = new Set<number>();
  const results: DirectoryList[] = [];
  for (const row of data) {
    if (
      !Number.isSafeInteger(row?.id) ||
      row.id <= 0 ||
      seen.has(row.id) ||
      typeof row.name !== "string" ||
      !row.name.trim()
    )
      continue;
    seen.add(row.id);
    results.push({
      id: "mdb-" + row.id,
      url: "https://mdblist.com/lists/" + row.id,
      name: row.name.trim(),
      author: typeof row.user_name === "string" ? row.user_name : "",
      description: typeof row.description === "string" ? row.description : "",
      count: Number.isSafeInteger(row.items) && row.items >= 0 ? row.items : undefined,
      media: typeof row.mediatype === "string" ? row.mediatype : "",
    });
  }
  return results;
}

export async function discoverLists(
  key: string,
  term: string,
  offset = 0,
): Promise<{ lists: DirectoryList[]; more: boolean }> {
  if (!key.trim())
    throw new Error("Add an MDBList API key in Settings → Library → Metadata providers.");
  const query = term.trim();
  const url = new URL(
    query ? "https://api.mdblist.com/lists/search" : "https://api.mdblist.com/lists/top",
  );
  url.searchParams.set("apikey", key.trim());
  url.searchParams.set("limit", "30");
  url.searchParams.set("offset", String(offset));
  if (query) url.searchParams.set("query", query);
  const response = await safeFetch(url.toString());
  if (response.status === 401 || response.status === 403)
    throw new Error("MDBList rejected the API key or this list is private.");
  if (response.status === 429)
    throw new Error("MDBList rate limit reached. Please try again later.");
  if (!response.ok) throw new Error("Could not load this list.");
  const data = await response.json();
  const lists = parseDirectory(data);
  return { lists, more: data.length === 30 };
}
