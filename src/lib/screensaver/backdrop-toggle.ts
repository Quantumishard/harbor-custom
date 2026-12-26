import type { ScreensaverMedia } from "@/lib/settings/types";
import { newScreensaverBackdrop } from "./media";

export function toggleScreensaverBackdrop(
  list: ScreensaverMedia[],
  selectedId: string | null,
  url: string,
  name: string,
) {
  const existing = list.find((media) => media.path === url);
  if (existing) {
    const media = list.filter((item) => item.id !== existing.id);
    return {
      added: false,
      screensaverMedia: media,
      screensaverMediaId: selectedId === existing.id ? (media[0]?.id ?? null) : selectedId,
    };
  }
  const media = newScreensaverBackdrop(url, name);
  if (!media) return null;
  return {
    added: true,
    screensaverMedia: [...list, media],
    screensaverMediaId: selectedId ?? media.id,
  };
}
