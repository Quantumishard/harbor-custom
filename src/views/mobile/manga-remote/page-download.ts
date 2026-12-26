import { validateRaster } from "@/lib/manga/download-integrity";
import { proxied } from "../manga-read/local-reader-types";

/** Select source page numbers, never a rendered spread or thumbnail. */
export function downloadablePageNumbers(
  pageUrls: readonly string[],
  page: number,
  spread?: readonly number[],
): number[] {
  const visible = spread?.length ? spread : [page + 1];
  return [...new Set(visible)].filter(
    (n) => Number.isInteger(n) && n > 0 && n <= pageUrls.length && !!pageUrls[n - 1],
  );
}

function safeName(value: string): string {
  return value
    .replace(/[<>:"/\\|?*]/g, "_")
    .replace(/\p{Cc}/gu, "_")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 80);
}

export async function fetchPageDownload(
  url: string,
  title: string,
  chapter: string,
  page: number,
  quality?: "fast" | "best",
) {
  const response = await fetch(proxied(url));
  if (!response.ok) throw new Error("Page unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const extension = await validateRaster(bytes);
  if (!extension) throw new Error("Invalid manga image");
  const filename = `${safeName(title) || "Manga"} - ${safeName(chapter) || "Chapter"} - Page ${String(page).padStart(3, "0")}${quality ? ` - ${quality === "best" ? "Best" : "Fast"}` : ""}.${extension}`;
  const type = extension === "jpg" ? "image/jpeg" : `image/${extension}`;
  return { filename, blob: new Blob([bytes], { type }) };
}

export function savePageDownload({
  filename,
  blob,
}: Awaited<ReturnType<typeof fetchPageDownload>>) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Mobile browsers may read the object URL asynchronously after the click.
    window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
  }
}

export type PageDownloadDestination = "pc" | "phone";
const DESTINATION_KEY = "harbor.manga.remote.page-download-destination.v1";

export function readPageDownloadDestination(): PageDownloadDestination | null {
  try {
    const value = localStorage.getItem(DESTINATION_KEY);
    return value === "pc" || value === "phone" ? value : null;
  } catch {
    return null;
  }
}

export function writePageDownloadDestination(destination: PageDownloadDestination | null): void {
  try {
    if (destination) localStorage.setItem(DESTINATION_KEY, destination);
    else localStorage.removeItem(DESTINATION_KEY);
  } catch {
    /* session choice still works without browser storage */
  }
}

export function pageDownloadRequestId(): string {
  // getRandomValues is available on HTTP LAN remotes, unlike randomUUID.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
