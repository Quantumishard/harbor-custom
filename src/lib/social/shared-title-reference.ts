import type { DmShare } from "./dm";
import { isPortableMangaId, portableMangaReference } from "@/lib/manga/portable-title";

export type SharedTitle = { id: string; title?: string; poster?: string; mediaType?: string };

export function readSharedTitle(title: SharedTitle): SharedTitle {
  const match = /^harbor-title:(movie|series|anime|manga):([A-Za-z0-9_-]+)$/.exec(title.id);
  if (!match) return title;
  try {
    const bytes = Uint8Array.from(atob(match[2].replace(/-/g, "+").replace(/_/g, "/")), (char) =>
      char.charCodeAt(0),
    );
    return {
      ...title,
      id: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      mediaType: match[1],
    };
  } catch {
    return title;
  }
}

export function sharedTitleKind(raw: SharedTitle): string | undefined {
  const title = readSharedTitle(raw);
  if (["movie", "series", "anime", "manga"].includes(title.mediaType ?? "")) return title.mediaType;
  if (isPortableMangaId(title.id)) return "manga";
  if (/^(tmdb:movie:|movie:)/.test(title.id)) return "movie";
  if (/^(tmdb:tv:|series:)/.test(title.id)) return "series";
  if (/^(kitsu|mal|anilist|anidb):/.test(title.id)) return "anime";
  return undefined;
}

/** Older servers retain id but drop mediaType, so the reference carries both. */
export async function sharedTitleForTransport(share?: DmShare): Promise<DmShare | undefined> {
  if (!share || share.type !== "title") return share;
  const title = readSharedTitle(share);
  const kind = sharedTitleKind(title);
  if (!kind) return share;
  if (kind === "manga" && title.title)
    return {
      ...share,
      id: isPortableMangaId(title.id)
        ? title.id
        : await portableMangaReference(title.title, title.poster),
      mediaType: "manga",
    };
  if (sharedTitleKind({ id: title.id }) === kind) return { ...share, id: title.id };
  const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(title.id)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const id = `harbor-title:${kind}:${encoded}`;
  if (id.length > 120) throw new Error("This title link is too long to share.");
  return { ...share, id };
}
