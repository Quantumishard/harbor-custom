import { downloadAnime4k } from "@/lib/anime4k";
import { downloadShader } from "@/lib/shaders";
import { SMART_PACKS } from "./smart-picture";

export type SmartPacks = {
  /** Folder of every pack that is whole on disk. */
  dirs: Record<string, string>;
  /** Packs that are not, and why the first of them is not. */
  failed: string[];
  error: string | null;
};

/**
 * Brings every file Smart picture can name onto the disk. Both downloaders
 * leave a file that is already there alone, so once the packs are whole this
 * asks the network for nothing and only reports where they are.
 */
export async function ensureSmartPacks(): Promise<SmartPacks> {
  const out: SmartPacks = { dirs: {}, failed: [], error: null };
  for (const id of Object.keys(SMART_PACKS)) {
    try {
      out.dirs[id] = id === "anime4k" ? await downloadAnime4k(false) : await downloadShader(id);
    } catch (e) {
      out.failed.push(id);
      out.error ??= typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
    }
  }
  return out;
}

let check: Promise<SmartPacks> | null = null;

/**
 * The same pass, once per app run, for the player: a pack that gained a file
 * since it was installed, or settings carried over from another computer,
 * would otherwise leave mpv a chain it drops without a word. A pass that left
 * a pack out is not kept, so the next title asks again.
 */
export function smartPacksChecked(): Promise<SmartPacks> {
  if (check) return check;
  const pass = ensureSmartPacks();
  check = pass;
  void pass.then((packs) => {
    if (packs.failed.length > 0 && check === pass) check = null;
  });
  return pass;
}
