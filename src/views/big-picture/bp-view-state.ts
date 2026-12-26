import { useCallback, useLayoutEffect, useState } from "react";
import { getBigPictureState, type BigPictureRoute } from "@/lib/big-picture";

// Search deliberately keeps nothing here. Its filter is derived from the live
// query, because a chip persisted across queries collapses the next result set
// to one group with nothing on screen saying why.
type Store = {
  libraryTab: string;
  liveCategory: string;
  serviceCategory: string;
  collectionCategory: string;
  collectionSource: string;
  sportsMode: string;
};

const store: Store = {
  libraryTab: "saved",
  liveCategory: "all",
  serviceCategory: "all",
  collectionCategory: "All",
  collectionSource: "all",
  sportsMode: "for-you",
};

// A pushed detail page unmounts the current screen. Popping it keeps the
// original route object, while a fresh tab has a different identity.
let entries = new WeakMap<BigPictureRoute, Map<string, unknown>>();

export function useBpEntryState<T>(slot: string, initial: T | (() => T)) {
  const [entry] = useState(() => {
    const { stack } = getBigPictureState();
    const route = stack[stack.length - 1];
    const saved = entries.get(route);
    if (saved) return saved;
    const values = new Map<string, unknown>();
    entries.set(route, values);
    return values;
  });
  const state = useState<T>(() =>
    entry.has(slot)
      ? (entry.get(slot) as T)
      : typeof initial === "function"
        ? (initial as () => T)()
        : initial,
  );
  const [value] = state;
  useLayoutEffect(() => {
    entry.set(slot, value);
  }, [entry, slot, value]);
  return state;
}

export function resetBpViewState(): void {
  entries = new WeakMap();
  store.libraryTab = "saved";
  store.liveCategory = "all";
  store.serviceCategory = "all";
  store.collectionCategory = "All";
  store.collectionSource = "all";
  store.sportsMode = "for-you";
}

export function useBpPersistedState<T extends string>(
  key: keyof Store,
  fallback: T,
): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => (store[key] as T) || fallback);
  const set = useCallback(
    (next: T) => {
      store[key] = next;
      setValue(next);
    },
    [key],
  );
  return [value, set];
}
