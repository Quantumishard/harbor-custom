/** Identify raster images independently of URL extensions and response headers.
 * A successful HTML error response must never become an offline manga page. */
export function rasterExtension(bytes: Uint8Array): string | null {
  const at = (offset: number, text: string) =>
    [...text].every((c, i) => bytes[offset + i] === c.charCodeAt(0));
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return "png";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "webp";
  if (at(4, "ftyp") && (at(8, "avif") || at(8, "avis"))) return "avif";
  return null;
}

export async function validateRaster(bytes: Uint8Array): Promise<string | null> {
  const ext = rasterExtension(bytes);
  if (!ext) return null;
  // The native WebView decodes the actual image, catching truncated or malformed files.
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const valid = bitmap.width > 0 && bitmap.height > 0;
      bitmap.close();
      return valid ? ext : null;
    } catch {
      return null;
    }
  }
  return ext;
}

export async function pageDigest(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    bytes.buffer instanceof ArrayBuffer ? bytes : new Uint8Array(bytes),
  );
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function pageSourceKey(url: string): Promise<string> {
  return pageDigest(new TextEncoder().encode(url));
}

export async function downloadIdentity(chapterId: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(chapterId));
  return [...new Uint8Array(hash).slice(0, 12)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("aborted", "AbortError"));
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException("aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function retryPage<T>(
  task: () => Promise<T>,
  signal: AbortSignal,
  beforeAttempt: () => Promise<void>,
  delays: readonly number[] = [400, 1200],
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await beforeAttempt();
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    try {
      return await task();
    } catch (error) {
      if (signal.aborted || (error as Error).name === "AbortError" || attempt >= delays.length)
        throw error;
      await abortableDelay(delays[attempt], signal);
    }
  }
}
