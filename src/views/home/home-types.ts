import type { Meta } from "@/lib/cinemeta";

export type HomeRow = {
  key: string;
  type: "movie" | "series";
  name: string;
  /** Name of the addon whose catalog this row is. Rows Harbor builds itself have none. */
  addonName?: string;
  metas: Meta[];
  page: number;
  hasMore: boolean;
  noDedup?: boolean;
  fetcher?: (page: number) => Promise<Meta[]>;
  sourceRow?: import("@/lib/custom-sources").SourceRow;
  libraryGroups?: import("@/lib/library-groups").LibraryGroup[];
  /** Set on the "Your Streaming" row, which shows services instead of titles. */
  services?: import("@/lib/settings").StreamingService[];
  /** Set on the other blocks that have a spot of their own, which draw themselves. */
  block?: (title: string, addonLabel: string | null) => import("react").ReactNode;
};

export type RowSpec = {
  key: string;
  type: "movie" | "series";
  name: string;
  noDedup?: boolean;
  fetcher: (page: number) => Promise<Meta[]>;
};
