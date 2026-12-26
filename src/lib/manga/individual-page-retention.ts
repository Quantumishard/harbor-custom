import { join } from "@tauri-apps/api/path";
import { readDir, readFile, remove } from "@tauri-apps/plugin-fs";
import { pageDigest, validateRaster } from "./download-integrity";
import {
  parseIndividualPageName,
  realEntry,
  type IndividualPageGroup,
  type IndividualPage,
} from "./individual-pages";

export function individualPageStem(name: string): string | undefined {
  if (!parseIndividualPageName(name)) return undefined;
  return name.replace(/(?:_(?:Fast|Best))?\.[^.]+$/i, "");
}
export function matchingEnhancedPages(
  group: IndividualPageGroup,
  original: IndividualPage,
): IndividualPage[] {
  const stem = individualPageStem(original.name);
  return original.quality === "original" && stem
    ? group.pages.filter((p) => p.quality !== "original" && individualPageStem(p.name) === stem)
    : [];
}
export function duplicateOriginals(group: IndividualPageGroup): IndividualPage[] {
  const enhanced = new Set(
    group.pages.filter((p) => p.quality !== "original").map((p) => individualPageStem(p.name)),
  );
  return group.pages.filter(
    (p) => p.quality === "original" && enhanced.has(individualPageStem(p.name)),
  );
}

/** Verify both actual files, then remove only the original. Never delete a
 * whole chapter, a different enhanced variant, a symlink or a missing/corrupt copy. */
export async function removeReplacedOriginal(input: {
  root: string;
  mangaFolder: string;
  originalName: string;
  enhancedName: string;
  expectedDigest?: string;
  valid?: () => boolean;
}): Promise<boolean> {
  const {
    root,
    mangaFolder,
    originalName,
    enhancedName,
    expectedDigest,
    valid = () => true,
  } = input;
  if (
    !valid() ||
    !realEntry({ name: mangaFolder, isSymlink: false }) ||
    parseIndividualPageName(originalName)?.quality !== "original" ||
    !parseIndividualPageName(enhancedName) ||
    parseIndividualPageName(enhancedName)?.quality === "original" ||
    individualPageStem(originalName) !== individualPageStem(enhancedName)
  )
    return false;
  const manga = await join(root, mangaFolder),
    dir = await join(manga, "Individual Pages");
  const original = await join(dir, originalName),
    enhanced = await join(dir, enhancedName);
  const safeFiles = async () => {
    if (!(await readDir(root)).some((e) => e.name === mangaFolder && e.isDirectory && realEntry(e)))
      return false;
    if (
      !(await readDir(manga)).some(
        (e) => e.name === "Individual Pages" && e.isDirectory && realEntry(e),
      )
    )
      return false;
    const entries = await readDir(dir);
    return [originalName, enhancedName].every((name) =>
      entries.some((e) => e.name === name && e.isFile && realEntry(e)),
    );
  };
  try {
    if (!(await safeFiles())) return false;
    const originalBytes = await readFile(original),
      enhancedBytes = await readFile(enhanced);
    if (!(await validateRaster(originalBytes)) || !(await validateRaster(enhancedBytes)))
      return false;
    const originalDigest = await pageDigest(originalBytes),
      enhancedDigest = await pageDigest(enhancedBytes);
    if (expectedDigest && expectedDigest !== originalDigest) return false;
    // Decode the stored images, not just the returned inference buffer. Require
    // an actually larger image with a matching aspect ratio before discarding source.
    if (typeof createImageBitmap !== "function") return false;
    const source = await createImageBitmap(new Blob([new Uint8Array(originalBytes)]));
    try {
      const result = await createImageBitmap(new Blob([new Uint8Array(enhancedBytes)]));
      try {
        if (
          result.width < source.width ||
          result.height < source.height ||
          (result.width === source.width && result.height === source.height) ||
          Math.abs(result.width / result.height / (source.width / source.height) - 1) > 0.02
        )
          return false;
      } finally {
        result.close();
      }
    } finally {
      source.close();
    }
    if (
      !valid() ||
      !(await safeFiles()) ||
      (await pageDigest(await readFile(enhanced))) !== enhancedDigest ||
      (await pageDigest(await readFile(original))) !== originalDigest ||
      !valid()
    )
      return false;
    await remove(original);
    return true;
  } catch {
    return false;
  }
}

export async function cleanUpOriginalPages(
  group: IndividualPageGroup,
  pages = duplicateOriginals(group),
  valid: () => boolean = () => true,
): Promise<{ removed: number; kept: number }> {
  let removed = 0,
    kept = 0;
  for (const original of pages) {
    if (!valid()) break;
    const variants = matchingEnhancedPages(group, original).sort(
      (a, b) => Number(b.quality === "best") - Number(a.quality === "best"),
    );
    let ok = false;
    for (const variant of variants) {
      if (
        await removeReplacedOriginal({
          root: group.root,
          mangaFolder: group.mangaFolder,
          originalName: original.name,
          enhancedName: variant.name,
          valid,
        })
      ) {
        ok = true;
        break;
      }
    }
    if (ok) removed++;
    else kept++;
  }
  return { removed, kept };
}
