import { useMemo } from "react";
import { AVATAR_CATALOG, avatarUrl } from "./catalog";
import { useAvatarPacks } from "./packs";

/** Every avatar in the catalog and added packs, including ones that need a background color. */
export function useAvatarCount(): number {
  return [...AVATAR_CATALOG, ...useAvatarPacks()].reduce((n, g) => n + g.items.length, 0);
}

/** The avatars that can be used as they are, so random picks draw from these. */
export function useAvatarValues(): string[] {
  const packs = useAvatarPacks();
  return useMemo(() => {
    const originals = AVATAR_CATALOG.filter((g) => !g.transparent).flatMap((g) =>
      g.items.map((i) => avatarUrl(i.id)),
    );
    const imported = packs.flatMap((p) => p.items.map((i) => i.data));
    return [...originals, ...imported];
  }, [packs]);
}
