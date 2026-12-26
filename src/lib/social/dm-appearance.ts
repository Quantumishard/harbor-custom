import { useSyncExternalStore } from "react";

export type DmAppearance = { width: number; height: number; textSize: number; spacing: number };
export const defaultDmAppearance: DmAppearance = {
  width: 420,
  height: 560,
  textSize: 14,
  spacing: 8,
};
const limits = {
  width: [320, 900],
  height: [300, 900],
  textSize: [12, 20],
  spacing: [4, 20],
} as const;
const key = "harbor.dm.appearance.v1";
const listeners = new Set<() => void>();

export function normalizeDmAppearance(raw: Partial<DmAppearance>): DmAppearance {
  return Object.fromEntries(
    Object.entries(defaultDmAppearance).map(([name, fallback]) => {
      const field = name as keyof DmAppearance;
      const value = raw?.[field];
      const [min, max] = limits[field];
      return [
        name,
        typeof value === "number" && Number.isFinite(value)
          ? Math.min(max, Math.max(min, Math.round(value)))
          : fallback,
      ];
    }),
  ) as DmAppearance;
}

let appearance = defaultDmAppearance;
try {
  appearance = normalizeDmAppearance(JSON.parse(localStorage.getItem(key) ?? "{}"));
} catch {
  /* Use defaultDmAppearance if storage is unavailable. */
}

export function saveDmAppearance(patch: Partial<DmAppearance>): void {
  const next = normalizeDmAppearance({ ...appearance, ...patch });
  localStorage.setItem(key, JSON.stringify(next));
  appearance = next;
  for (const listener of listeners) listener();
}

export function resetDmAppearance(): void {
  saveDmAppearance(defaultDmAppearance);
}

export function useDmAppearance(): DmAppearance {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => appearance,
    () => defaultDmAppearance,
  );
}
