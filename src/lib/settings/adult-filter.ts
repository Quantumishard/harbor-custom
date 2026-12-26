import type { ContentFilters } from "./types";

// Before unification, missing addon consent meant adult addons were hidden.
export function storedAdultFilter(
  settings: {
    hideContent?: Partial<ContentFilters>;
    showAdultAddons?: boolean;
  } | null,
): boolean {
  const filters = settings?.hideContent;
  if (filters?.adult !== false) return true;
  return settings?.showAdultAddons === undefined
    ? filters.unifiedAdult !== true
    : settings.showAdultAddons !== true;
}
