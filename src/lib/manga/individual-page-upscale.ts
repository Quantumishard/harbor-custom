import { join } from "@tauri-apps/api/path";
import { readDir, readFile, writeFile } from "@tauri-apps/plugin-fs";
import {
  defaultMangaDownloadDir,
  getMangaDownloadDir,
  notifyIndividualPageDownloads,
} from "@/lib/manga-downloads";
import { removeReplacedOriginal } from "./individual-page-retention";
import { parseIndividualPageName, realEntry } from "./individual-pages";
import { pageDigest, validateRaster } from "./download-integrity";
import { enhancePageForExport, type UpscaleQuality } from "./upscale/export-page";
import type { UpscaleJobInput } from "./upscale/queue-core";

/** Resolve only previously scanned exports inside the currently configured/default roots.
 * Persisted jobs never grant a new filesystem scope or trust a caller-provided output path. */
async function savedPageFile(job: UpscaleJobInput) {
  const item = job.individualPage;
  const parsed = item && parseIndividualPageName(item.name);
  if (
    !item ||
    !parsed ||
    parsed.quality !== "original" ||
    item.page !== parsed.page ||
    !realEntry({ name: item.mangaFolder, isSymlink: false })
  )
    throw Error("Original page is no longer available");
  const roots = [getMangaDownloadDir(), await defaultMangaDownloadDir()].filter(Boolean);
  if (!roots.includes(item.root)) throw Error("Saved page folder is no longer available");
  const folder = await join(item.root, item.mangaFolder),
    dir = await join(folder, "Individual Pages");
  const entries = async (requireOriginal = true) => {
    if (
      !(await readDir(item.root)).some(
        (e) => e.name === item.mangaFolder && e.isDirectory && realEntry(e),
      )
    )
      throw Error("Saved page folder is no longer available");
    if (
      !(await readDir(folder)).some(
        (e) => e.name === "Individual Pages" && e.isDirectory && realEntry(e),
      )
    )
      throw Error("Saved page folder is no longer available");
    const files = await readDir(dir);
    if (requireOriginal && !files.some((e) => e.name === item.name && e.isFile && realEntry(e)))
      throw Error("Original page is no longer available");
    return files;
  };
  const stem = item.name.replace(/\.[^.]+$/, "");
  const existing = async (quality: UpscaleQuality) => {
    const suffix = quality === "best" ? "Best" : "Fast";
    const files = await entries(false);
    const match = files.find(
      (e) =>
        e.name.replace(/\.[^.]+$/, "") === `${stem}_${suffix}` &&
        parseIndividualPageName(e.name)?.quality === quality,
    );
    if (!match) return undefined;
    if (
      !match.isFile ||
      !realEntry(match) ||
      !(await validateRaster(await readFile(await join(dir, match.name))))
    )
      throw Error("Existing enhanced image is invalid");
    return match.name;
  };
  return { item, dir, stem, existing, entries };
}

/** Older jobs did not record actual model. Infer only from an unambiguous saved file. */
export async function legacySavedPageModel(
  job: UpscaleJobInput,
): Promise<UpscaleQuality | undefined> {
  const { existing } = await savedPageFile(job);
  const fast = await existing("fast"),
    best = await existing("best");
  if (job.quality === "fast") return fast ? "fast" : undefined;
  return Boolean(fast) === Boolean(best) ? undefined : fast ? "fast" : "best";
}

export async function upscaleSavedIndividualPage(
  job: UpscaleJobInput,
  valid: () => boolean,
  onModel?: (model: UpscaleQuality) => void,
  canRemoveOriginal: () => boolean = () => job.keepUpscaledOnly === true,
  beforeRemove?: (model: UpscaleQuality) => void,
): Promise<UpscaleQuality> {
  const check = () => {
    if (!valid()) throw Error("Page is no longer available");
  };
  check();
  const { item, dir, stem, existing, entries } = await savedPageFile(job);
  const finish = async (model: UpscaleQuality, name: string, digest?: string) => {
    check();
    if (job.keepUpscaledOnly === true && canRemoveOriginal()) {
      beforeRemove?.(model);
      const removed = await removeReplacedOriginal({
        root: item.root,
        mangaFolder: item.mangaFolder,
        originalName: item.name,
        enhancedName: name,
        expectedDigest: digest,
        valid: () => valid() && canRemoveOriginal(),
      });
      if (removed) notifyIndividualPageDownloads();
    }
    return model;
  };
  const files = await entries(false);
  const hasOriginal = files.some((e) => e.name === item.name && e.isFile && realEntry(e));
  if (!hasOriginal) {
    // A restart may occur just after a successfully validated original removal.
    // Only a durably recorded completed model can satisfy that interrupted job.
    const prior = (job as import("./upscale/queue-core").UpscaleJob).modelCounts;
    const model = prior?.best ? "best" : prior?.fast ? "fast" : undefined;
    if (job.keepUpscaledOnly === true && model && (await existing(model))) {
      onModel?.(model);
      return model;
    }
    throw Error("Original page is no longer available");
  }
  const cachedQuality = job.quality === "adaptive" ? "best" : job.quality;
  const cached = await existing(cachedQuality);
  if (cached) {
    onModel?.(cachedQuality);
    return finish(cachedQuality, cached);
  }
  const original = await join(dir, item.name);
  const bytes = await readFile(original);
  const digest = await pageDigest(bytes);
  if (!(await validateRaster(bytes))) throw Error("Original page is no longer available");
  check();
  // A content-specific key avoids stale reuse if an exported original is replaced.
  const result = await enhancePageForExport({
    key: `individual-export:${digest}:0`,
    url: "",
    sourceBlob: new Blob([new Uint8Array(bytes)]),
    quality: job.quality,
    onModel,
    autoDownload: job.autoDownload,
    priority: true,
    valid,
  });
  check();
  const alreadySaved = await existing(result.quality);
  if (alreadySaved) return finish(result.quality, alreadySaved, digest);
  // Recheck source identity and folder immediately before saving. Never enhance an enhanced file.
  if ((await pageDigest(await readFile(original))) !== digest)
    throw Error("Original page is no longer available");
  const output = new Uint8Array(await result.blob.arrayBuffer());
  const extension = await validateRaster(output);
  if (!extension) throw Error("Could not save enhanced page");
  const name = `${stem}_${result.quality === "best" ? "Best" : "Fast"}.${extension}`;
  const target = await join(dir, name);
  check();
  try {
    await writeFile(target, output, { createNew: true });
  } catch {
    const concurrent = await existing(result.quality);
    if (!concurrent) throw Error("Could not save enhanced page");
    return finish(result.quality, concurrent, digest);
  }
  notifyIndividualPageDownloads();
  return finish(result.quality, name, digest);
}
