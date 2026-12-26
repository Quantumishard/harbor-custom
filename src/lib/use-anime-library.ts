import { useEffect } from "react";
import { absorbCloudAnimeCw } from "@/lib/anime-cw-absorb";
import { cachedLibrary, libraryIfChanged, type LibraryItem } from "@/lib/stremio";
import { useStateOf } from "@/lib/use-state-of";

/**
 * What the Stremio account holds, for a page with anime, asked for again when the window comes back.
 * What another page has read of the same account a moment ago is there at once.
 * The anime somebody is in the middle of there is also kept on this PC, unless the profile has
 * "Continue watching" to itself.
 */
export function useAnimeLibrary(authKey: string | null, hideSharedCw: boolean): LibraryItem[] {
  const [items, setItems] = useStateOf<LibraryItem[]>(authKey, cachedLibrary(authKey) ?? []);
  useEffect(() => {
    if (!authKey) return;
    let cancelled = false;
    const load = () => {
      libraryIfChanged(authKey)
        .then((held) => {
          if (cancelled) return;
          setItems(held);
          if (!hideSharedCw) absorbCloudAnimeCw(held);
        })
        .catch(() => {});
    };
    load();
    const refresh = () => {
      if (document.visibilityState === "visible") load();
    };
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
    };
  }, [authKey, hideSharedCw]);
  return items;
}
