import * as looks from "../../src/lib/logo-look.ts";
import { evaluateModule } from "./module-dom.ts";

type Memory = {
  peekLogo: (src: string, onDark: boolean) => unknown;
  settleLogo?: (src: string, onDark: boolean) => Promise<unknown>;
  ownLogo?: (src: string, onDark: boolean) => unknown;
  stopWaiting?: (src: string, onDark: boolean) => unknown;
};

const asItComes = (src: string) => ({ src, look: null });
const plain: Memory = { peekLogo: asItComes };

/** A logo that is there but not shown yet; what reads the page out hears its title all the same. */
export const waits = (img: Element | null) => img?.hasAttribute("data-logo-waits");

/** The real logo of a title as mocks for `evaluateModule`; without a memory every logo is drawn as it comes. */
export function titleLogoParts(memory: Memory = plain): Record<string, Record<string, any>> {
  const settled = evaluateModule("src/lib/use-settled-logo.ts", {
    "@/lib/logo-look-memory": { ownLogo: asItComes, stopWaiting: asItComes, ...memory },
  });
  return {
    "@/lib/use-settled-logo": settled,
    "@/components/title-logo": evaluateModule("src/components/title-logo.tsx", {
      "@/lib/logo-look": looks,
      "@/lib/use-settled-logo": settled,
      "./title-logo.css": {},
    }),
  };
}

/** A page without a screen has no sizes to watch. */
export class NoSizes {
  observe() {}
  disconnect() {}
}
