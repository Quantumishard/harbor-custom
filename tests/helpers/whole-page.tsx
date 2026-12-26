import type { ComponentType, ReactNode } from "react";
import "./window-keys.tsx";

/** Rows are drawn when they come near: here all of them are. */
class Near {
  constructor(private tell: (seen: object[]) => void) {}
  observe(target: Element) {
    queueMicrotask(() => this.tell([{ target, isIntersecting: true }]));
  }
  unobserve() {}
  disconnect() {}
}
const { MutationObserver } = window as unknown as typeof globalThis;
Object.assign(globalThis, { IntersectionObserver: Near, MutationObserver });

const around: ComponentType<{ children: ReactNode }>[] = [
  (await import("@/lib/onboarding")).OnboardingProvider,
  (await import("@/lib/publicmetadb/provider")).PublicMetaDbProvider,
  (await import("@/lib/rankings")).RankingsProvider,
  (await import("@/lib/media-favorites")).MediaFavoritesProvider,
  (await import("@/lib/character-favorites")).CharacterFavoritesProvider,
  (await import("@/lib/manga-favorites")).MangaFavoritesProvider,
  (await import("@/lib/local-watchlist")).LocalWatchlistProvider,
  (await import("@/lib/context-menu")).ContextMenuProvider,
  (await import("@/lib/top-rank-modal")).TopRankModalProvider,
];

/** A whole page such as Home, with what it asks of the app beyond a window. */
export const wholePage = (page: ReactNode) =>
  around.reduceRight<ReactNode>((inner, Around) => <Around>{inner}</Around>, page);
