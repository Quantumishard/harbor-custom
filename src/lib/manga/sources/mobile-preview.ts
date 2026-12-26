import { MANGA_PAGE, type MangaProvider, type MangaSummary } from "../types";

const ID = "mobile-preview-catalog";
type CatalogEntry = {
  id: string;
  title: string;
  creator?: string;
  description?: string;
  poster: string;
  year?: number;
};

let catalogRequest: Promise<MangaSummary[]> | undefined;

function loadCatalog(): Promise<MangaSummary[]> {
  catalogRequest ??= fetch(`${import.meta.env.BASE_URL}spooktober/manga-expanded.json`)
    .then(async (response) => {
      if (!response.ok) throw new Error("Could not load the preview catalog");
      const { items } = (await response.json()) as { items: CatalogEntry[] };
      return items.map(({ id, title, creator, description, poster, year }) => ({
        id: `${ID}-${id}`,
        title,
        author: creator,
        description,
        cover: poster,
        year,
      }));
    })
    .catch((error: unknown) => {
      catalogRequest = undefined;
      throw error;
    });
  return catalogRequest;
}

async function detail(id: string) {
  return (await loadCatalog()).find((item) => item.id === id) ?? null;
}

export const mobilePreviewMangaProvider: MangaProvider = {
  id: ID,
  name: "Preview catalog",
  popular: async (offset) => (await loadCatalog()).slice(offset, offset + MANGA_PAGE),
  search: async (query, offset) => {
    const needle = query.trim().toLocaleLowerCase();
    return (await loadCatalog())
      .filter((item) => item.title.toLocaleLowerCase().includes(needle))
      .slice(offset, offset + MANGA_PAGE);
  },
  detail,
  chapters: async (id) => {
    const item = await detail(id);
    return item?.cover
      ? [{ id, chapter: "1", title: "Cover preview", pages: 1, language: "en", group: "Preview" }]
      : [];
  },
  pageUrls: async (id) => {
    const item = await detail(id);
    return item?.cover ? [item.cover] : [];
  },
};
