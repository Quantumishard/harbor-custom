import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { cachedLibrary, libraryIfChanged, type LibraryItem } from "@/lib/stremio";
import type { BpLibStatus } from "./bp-library-types";

const EMPTY: LibraryItem[] = [];

export function useStremioItems(enabled: boolean, reload: number) {
  const { authKey } = useAuth();
  const [cloud, setCloud] = useState<{
    authKey: typeof authKey;
    items: LibraryItem[] | undefined;
    status: BpLibStatus;
  }>(() => ({ authKey, items: cachedLibrary(authKey), status: authKey ? "loading" : "ready" }));
  useEffect(() => {
    if (!authKey) {
      setCloud((old) =>
        old.authKey === authKey ? old : { authKey, items: undefined, status: "ready" },
      );
      return;
    }
    if (!enabled) return;
    let alive = true;
    setCloud((old) =>
      old.authKey === authKey && old.status === "loading"
        ? old
        : {
            authKey,
            items: cachedLibrary(authKey) ?? (old.authKey === authKey ? old.items : undefined),
            status: "loading",
          },
    );
    libraryIfChanged(authKey)
      .then((items) => {
        if (alive) setCloud({ authKey, items, status: "ready" });
      })
      .catch(() => {
        if (alive) setCloud((old) => ({ ...old, status: "error" }));
      });
    return () => {
      alive = false;
    };
  }, [enabled, authKey, reload]);
  // An account switch renders before the previous effect is cleaned up.
  const same = cloud.authKey === authKey;
  const status: BpLibStatus = same ? cloud.status : authKey ? "loading" : "ready";
  const items = (same ? cloud.items : cachedLibrary(authKey)) ?? EMPTY;
  return { items, status, signedIn: Boolean(authKey) };
}
