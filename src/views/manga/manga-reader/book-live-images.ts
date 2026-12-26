// The flipbook keeps its original page URLs and geometry for the lifetime of
// a chapter. Swap only the decoded image on an existing WebGL texture; never
// recreate the vendor book, change its current spread, or reset native zoom.
type Texture = { image?: unknown; needsUpdate?: boolean };
type Material = { map?: Texture };
type Sheet = {
  indexF?: number;
  indexB?: number;
  sizeFront?: number;
  sizeBack?: number;
  cube?: { material?: Material[] };
};
type LiveBook = {
  options?: { pages?: { src?: string }[] };
  Book?: { pages?: Sheet[]; needsUpdate?: boolean };
};
type Decoded = { bitmap?: ImageBitmap; pending?: Promise<void>; failedAt?: number };
type Applied = { original: unknown; url: string; bitmap: ImageBitmap };

export function createBookLiveImages(
  decode: (url: string) => Promise<ImageBitmap> = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Upscaled page unavailable");
    return createImageBitmap(await response.blob());
  },
  onDecoded?: () => void,
) {
  const decoded = new Map<string, Decoded>();
  const applied = new Map<Texture, Applied>();
  let instance: LiveBook | null = null;

  const restore = (texture: Texture, entry: Applied) => {
    // The vendor can recycle a texture for another leaf before the next tick.
    // Never overwrite its newly loaded image with an unrelated old page.
    if (texture.image !== entry.bitmap) return;
    texture.image = entry.original;
    texture.needsUpdate = true;
    if (instance?.Book) instance.Book.needsUpdate = true;
  };
  const clear = () => {
    for (const [texture, entry] of applied) restore(texture, entry);
    applied.clear();
    for (const entry of decoded.values()) entry.bitmap?.close();
    decoded.clear();
    instance = null;
  };
  const ensure = (url: string) => {
    let entry = decoded.get(url);
    if (entry?.bitmap || entry?.pending || (entry?.failedAt && Date.now() - entry.failedAt < 2000))
      return;
    entry = {};
    decoded.set(url, entry);
    const local = entry;
    local.pending = Promise.resolve()
      .then(() => decode(url))
      .then((bitmap) => {
        if (decoded.get(url) !== local) bitmap.close();
        else {
          local.bitmap = bitmap;
          onDecoded?.();
        }
      })
      .catch(() => {
        local.failedAt = Date.now();
      })
      .finally(() => {
        local.pending = undefined;
      });
  };

  function tick(book: unknown, pages: string[], overrides: (string | null)[]) {
    const next = book as LiveBook | null;
    if (next !== instance) {
      // The same chapter can finish constructing its WebGL book after decoding.
      // Keep prepared bitmaps while releasing any previous instance's textures.
      for (const [texture, entry] of applied) restore(texture, entry);
      applied.clear();
      instance = next;
    }
    const view = instance?.Book;
    const descriptors = instance?.options?.pages;
    // Decode all bounded nearby overrides before the vendor allocates their
    // sheet textures. Do not wait for a leaf to become visible.
    const wanted = new Set(overrides.filter((url): url is string => !!url));
    for (const url of wanted) ensure(url);
    if (!view?.pages || !descriptors) {
      for (const [url, entry] of decoded)
        if (!wanted.has(url)) {
          decoded.delete(url);
          entry.bitmap?.close();
        }
      return;
    }
    const bySource = new Map<string, string>();
    pages.forEach((src, index) => {
      const url = overrides[index];
      if (url) bySource.set(src, url);
    });
    const candidates = new Map<Texture, string>();
    for (const sheet of view.pages) {
      const materials = sheet.cube?.material;
      if (!materials) continue;
      const front = sheet.indexF == null ? undefined : descriptors[sheet.indexF]?.src;
      const back = sheet.indexB == null ? undefined : descriptors[sheet.indexB]?.src;
      const frontUrl = front && bySource.get(front);
      const backUrl = back && bySource.get(back);
      if (sheet.sizeFront && frontUrl && materials[4]?.map?.image)
        candidates.set(materials[4].map, frontUrl);
      if (sheet.sizeBack && backUrl && materials[5]?.map?.image)
        candidates.set(materials[5].map, backUrl);
    }
    for (const [texture, entry] of applied) {
      if (!candidates.has(texture)) {
        restore(texture, entry);
        applied.delete(texture);
      }
    }
    for (const [texture, url] of candidates) {
      ensure(url);
      const bitmap = decoded.get(url)?.bitmap;
      if (!bitmap) continue; // original or previous quality stays visible
      const previous = applied.get(texture);
      if (previous?.url === url && texture.image === bitmap) continue;
      applied.set(texture, {
        original: previous && texture.image === previous.bitmap ? previous.original : texture.image,
        url,
        bitmap,
      });
      texture.image = bitmap;
      texture.needsUpdate = true;
      view.needsUpdate = true;
    }
    const keep = new Set([
      ...wanted,
      ...candidates.values(),
      ...[...applied.values()].map((e) => e.url),
    ]);
    for (const [url, entry] of decoded) {
      if (!keep.has(url)) {
        decoded.delete(url);
        entry.bitmap?.close();
      }
    }
  }
  return { tick, dispose: clear };
}
