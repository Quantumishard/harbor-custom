import { createContext, useContext, type ReactNode } from "react";
import type { LibraryItem } from "@/lib/stremio";
import { useMobileCw } from "@/views/mobile/mobile-cw-row";
import { useBpCwAdvance } from "./use-bp-cw";

const Resume = createContext<LibraryItem[]>([]);

// The two tabs use the same reconciled checkpoints. Keep their subscriptions
// above the keyed page, and still refresh cloud progress on entry.
export function BpResume({ tab, children }: { tab: string; children: ReactNode }) {
  const cards = useBpCwAdvance(useMobileCw(40, true, tab));
  return <Resume.Provider value={cards}>{children}</Resume.Provider>;
}

export function useBpResume() {
  return useContext(Resume);
}
