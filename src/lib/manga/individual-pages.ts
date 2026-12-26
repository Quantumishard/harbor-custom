import { join } from "@tauri-apps/api/path";
import { convertFileSrc } from "@tauri-apps/api/core";
import { readDir, remove, stat } from "@tauri-apps/plugin-fs";

export type IndividualPage = {
  path: string;
  name: string;
  imageUrl: string;
  chapter: string;
  page: number;
  quality: "original" | "fast" | "best";
};
export type IndividualPageGroup = {
  root: string;
  mangaFolder: string;
  path: string;
  title: string;
  pages: IndividualPage[];
};
/** Walk the same sorted image list as the download gallery, including variants. */
export function adjacentIndividualPage(
  group: IndividualPageGroup,
  path: string,
  direction: -1 | 1,
): IndividualPage | undefined {
  const index = group.pages.findIndex((page) => page.path === path);
  if (index < 0 || group.pages.length < 2) return undefined;
  return group.pages[(index + direction + group.pages.length) % group.pages.length];
}
const pattern = /^Chapter (.+)_Page ([1-9]\d*)(?:_(Fast|Best))?\.(?:jpe?g|png|webp|gif|avif)$/i;
export function parseIndividualPageName(name: string) {
  const match = pattern.exec(name);
  if (!match || /[\\/]/.test(name)) return null;
  const page = Number(match[2]);
  if (!Number.isSafeInteger(page)) return null;
  const quality =
    match[3]?.toLowerCase() === "best"
      ? ("best" as const)
      : match[3]?.toLowerCase() === "fast"
        ? ("fast" as const)
        : ("original" as const);
  return { chapter: match[1].replace(/_/g, " "), page, quality };
}
export const realEntry = (entry: { name: string; isSymlink: boolean }) =>
  !entry.isSymlink && entry.name !== "." && entry.name !== ".." && !/[\\/]/.test(entry.name);
const compare = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** Only direct, recognized image exports in Harbor's Individual Pages folders.
 * Never traverses chapter folders, arbitrary nested directories or symlinks. */
export async function listIndividualPages(
  roots: readonly string[],
): Promise<IndividualPageGroup[]> {
  const groups = new Map<string, IndividualPageGroup>();
  for (const root of new Set(roots.filter(Boolean))) {
    let mangaDirs: Awaited<ReturnType<typeof readDir>>;
    try {
      mangaDirs = await readDir(root);
    } catch (error) {
      // A never-used default location is normal; access or I/O errors are not.
      const info = await stat(root).catch(() => null);
      if (info?.isDirectory) throw error;
      continue;
    }
    for (const manga of mangaDirs) {
      if (!manga.isDirectory || !realEntry(manga)) continue;
      const mangaPath = await join(root, manga.name);
      const dirs = await readDir(mangaPath).catch(() => []);
      const individual = dirs.find(
        (d) => d.name === "Individual Pages" && d.isDirectory && realEntry(d),
      );
      if (!individual) continue;
      const path = await join(mangaPath, individual.name);
      if (groups.has(path)) continue;
      const files = await readDir(path);
      const pages: IndividualPage[] = [];
      for (const file of files) {
        if (!file.isFile || !realEntry(file)) continue;
        const parsed = parseIndividualPageName(file.name);
        if (!parsed) continue;
        const filePath = await join(path, file.name);
        pages.push({
          ...parsed,
          path: filePath,
          name: file.name,
          imageUrl: convertFileSrc(filePath),
        });
      }
      if (pages.length) {
        const rank = { original: 0, fast: 1, best: 2 };
        pages.sort(
          (a, b) =>
            compare(a.chapter, b.chapter) ||
            a.page - b.page ||
            rank[a.quality] - rank[b.quality] ||
            compare(a.name, b.name),
        );
        groups.set(path, {
          root,
          mangaFolder: manga.name,
          path,
          title: manga.name.replace(/_+/g, " "),
          pages,
        });
      }
    }
  }
  return [...groups.values()].sort((a, b) => compare(a.title, b.title));
}

/** The view passes only entries returned by the scanner. Recheck the exact file
 * and parent before deleting, and never remove a folder or a symlink. */
export async function deleteIndividualPage(
  group: IndividualPageGroup,
  page: IndividualPage,
): Promise<void> {
  if (
    !group.pages.some((p) => p.path === page.path) ||
    !parseIndividualPageName(page.name) ||
    (await join(group.path, page.name)) !== page.path
  )
    throw Error("Invalid individual page");
  const parent = await stat(group.path);
  if (!parent.isDirectory || parent.isSymlink) throw Error("Invalid individual page folder");
  const entries = await readDir(group.path);
  if (!entries.some((e) => e.name === page.name && e.isFile && realEntry(e)))
    throw Error("Page is no longer available");
  await remove(page.path);
}
