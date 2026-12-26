import { portableImage } from "@/lib/layout-sync/portable-image";

const IMAGES = new Set(["coverImageUrl", "focusGifUrl", "backdropImageUrl", "image"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Leaves out pictures that are files or carry a key. A picture the user removed stays null. */
export function withoutLocalImages(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutLocalImages);
  if (!isObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!IMAGES.has(key)) out[key] = withoutLocalImages(item);
    else if (!item || portableImage(item)) out[key] = item;
  }
  return out;
}

/** Puts this device's own pictures back into a received value, matching entries by their id. */
export function withLocalImages(incoming: unknown, local: unknown): unknown {
  if (Array.isArray(incoming)) {
    const mine = Array.isArray(local) ? local.filter(isObject) : [];
    return incoming.map((item) =>
      isObject(item) && typeof item.id === "string"
        ? withLocalImages(
            item,
            mine.find((own) => own.id === item.id),
          )
        : item,
    );
  }
  if (!isObject(incoming) || !isObject(local)) return incoming;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(incoming)) out[key] = withLocalImages(item, local[key]);
  for (const key of IMAGES) {
    if (!(key in out) && local[key] && !portableImage(local[key])) out[key] = local[key];
  }
  return out;
}
