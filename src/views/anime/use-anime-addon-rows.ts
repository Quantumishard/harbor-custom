import { useEffect, useRef, useState } from "react";
import { activeScopedProfileId } from "@/lib/active-profile-id";
import { subscribeInstalledAddons } from "@/lib/addon-store";
import type { AddonRow } from "@/lib/addons";
import { loadAnimeAddonRows } from "@/lib/addons-anime-filter";

/**
 * The anime catalogs of the installed add-ons. As on Home, a profile without an account is given
 * the add-ons of one that has it.
 */
export function useAnimeAddonRows(authKey: string | null): AddonRow[] {
  const [rows, setRows] = useState<AddonRow[]>([]);
  const [changes, setChanges] = useState(0);
  const rowsOf = useRef<string | null>(null);
  useEffect(() => subscribeInstalledAddons(() => setChanges((n) => n + 1)), []);
  useEffect(() => {
    const person = activeScopedProfileId();
    const shown = rowsOf.current === person;
    if (!shown) setRows((before) => (before.length > 0 ? [] : before));
    const show = (next: AddonRow[]) => {
      rowsOf.current = person;
      setRows(next);
    };
    return loadAnimeAddonRows(authKey, show, shown);
  }, [authKey, changes]);
  return rows;
}
