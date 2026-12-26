import type { EBook } from "./api";

// Open Library search includes fields such as author names and edition
// counts that the individual work response does not supply.
function mergeVolume(preview: EBook, detail: EBook): EBook {
  return detail.source === "openlibrary"
    ? {
        ...preview,
        ...detail,
        authors: detail.authors.length ? detail.authors : preview.authors,
        genres: detail.genres.length ? detail.genres : preview.genres,
        description: detail.description || preview.description,
        cover: detail.cover ?? preview.cover,
        year: detail.year ?? preview.year,
        publishedAt: detail.publishedAt ?? preview.publishedAt,
      }
    : detail;
}

export function selectedBookDetail(preview: EBook | undefined, detail: EBook): EBook {
  if (!preview) return detail;
  const same = preview.id === detail.id;
  if (!preview.books?.length) return same ? mergeVolume(preview, detail) : preview;
  const books = preview.books.map((volume) =>
    volume.id === detail.id ? mergeVolume(volume, detail) : volume,
  );
  return { ...(same ? mergeVolume(preview, detail) : preview), books };
}
