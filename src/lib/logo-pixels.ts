import { safeFetchBytes } from "@/lib/safe-fetch";

const WIDEST = 400;
const PATIENCE_MS = 15_000;
const DECODED_WITHIN_MS = 3_000;

/**
 * A page may not read every picture it shows: the logo server sometimes sends its cross-origin header twice, and
 * TMDB sends none for a plain <img>, whose answer then lies in the cache. Those are fetched once more.
 */
export async function logoBytes(src: string): Promise<Blob> {
  const signal = () => AbortSignal.timeout(PATIENCE_MS);
  let answer: Response;
  try {
    answer = await fetch(src, { signal: signal() });
  } catch {
    answer =
      "__TAURI_INTERNALS__" in window
        ? await safeFetchBytes(src, undefined, PATIENCE_MS)
        : await fetch(src, { signal: signal(), cache: "reload" });
  }
  if (!answer.ok) throw new Error(`no logo: ${answer.status}`);
  return answer.blob();
}

export type LogoPixels = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  natural: { width: number; height: number };
};

/** Logos are read one after the other, so one that never gets ready must not keep its turn. */
async function decoded(picture: HTMLImageElement): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, giveUp) => {
    timer = setTimeout(() => giveUp(new Error("logo not decoded in time")), DECODED_WITHIN_MS);
  });
  try {
    await Promise.race([picture.decode(), tooLong]);
  } finally {
    clearTimeout(timer);
  }
}

/** The points of a small copy of the picture; null for one without a size. */
export async function readLogoPixels(bytes: Blob): Promise<LogoPixels | null> {
  const url = URL.createObjectURL(bytes);
  try {
    const picture = new Image();
    picture.src = url;
    await decoded(picture);
    const natural = { width: picture.naturalWidth, height: picture.naturalHeight };
    if (!natural.width || !natural.height) return null;
    const scale = Math.min(1, WIDEST / natural.width, WIDEST / natural.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(natural.width * scale));
    canvas.height = Math.max(1, Math.round(natural.height * scale));
    const draw = canvas.getContext("2d", { willReadFrequently: true });
    if (!draw) return null;
    draw.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = draw.getImageData(0, 0, canvas.width, canvas.height);
    return { data, width, height, natural };
  } finally {
    URL.revokeObjectURL(url);
  }
}
