import { createContext, type Dispatch, type SetStateAction } from "react";
import type { SearchResults } from "@/lib/search";
import type { AddonQuery } from "@/lib/search-addons";

export type SearchState = {
  open: boolean;
  query: string;
  results: SearchResults | null;
  // Keep pending addon slots separate so results remain null until there is something to show.
  addonQueries: AddonQuery[];
  status: "idle" | "typing" | "loading" | "done";
  allProvidersFailed: boolean;
  recent: string[];
};

export type SearchActions = {
  setOpen: (open: boolean) => void;
  setQuery: Dispatch<SetStateAction<string>>;
  clear: () => void;
  closeForNavigation: () => void;
  recordRecent: (q: string) => void;
  removeRecent: (q: string) => void;
  clearRecent: () => void;
  setAiHold: (hold: boolean) => void;
  retry: () => void;
};

export type SearchData = Omit<SearchState, "open">;

// Keep context identity independent of hot updates to the provider's search dependencies.
export const DataCtx = createContext<SearchData | null>(null);
export const OpenCtx = createContext<boolean | null>(null);
export const ActionsCtx = createContext<SearchActions | null>(null);
