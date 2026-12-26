import { evaluateModule } from "./module-dom.ts";
import * as look from "../../src/lib/logo-look.ts";

export const W = 10;
export const H = 4;
export const WHITE = [255, 255, 255];
export const BLACK = [0, 0, 0];

type Known = { src: string; look: look.LogoLook | null } | undefined;
export type Memory = {
  peekLogo: (src: string, onDark?: boolean) => Known;
  settleLogo: (src: string, onDark?: boolean) => Promise<NonNullable<Known>>;
  ownLogo: (src: string, onDark?: boolean) => NonNullable<Known>;
  stopWaiting: (src: string, onDark?: boolean) => NonNullable<Known>;
  noteOtherLogos: (src: string, others: string[]) => void;
};

/** The real memory of the logos, for made-up pictures of one color each: letters with clear room between them. */
export function logoMemory(
  pictures: Record<string, number[]>,
  {
    pinned = [],
    disk = new Map<string, string>(),
    slow = {},
  }: {
    pinned?: string[];
    disk?: Map<string, string>;
    slow?: Record<string, Promise<void>>;
  } = {},
) {
  const read: string[] = [];
  const atOnce = { now: 0, most: 0 };
  const coming = { now: 0, most: 0 };
  const g = globalThis as Record<string, unknown>;
  g.localStorage = {
    getItem: (key: string) => disk.get(key) ?? null,
    setItem: (key: string, value: string) => void disk.set(key, value),
    removeItem: (key: string) => void disk.delete(key),
    key: (at: number) => [...disk.keys()][at] ?? null,
    get length() {
      return disk.size;
    },
  };
  const memory = evaluateModule("src/lib/logo-look-memory.ts", {
    "@/lib/logo-look": look,
    "@/lib/title-logo": { isPinnedLogo: (src: string) => pinned.includes(src) },
    "@/lib/logo-pixels": {
      logoBytes: async (src: string) => {
        read.push(src);
        coming.most = Math.max(coming.most, ++coming.now);
        try {
          await slow[src];
        } finally {
          coming.now--;
        }
        return src;
      },
      readLogoPixels: async (src: string) => {
        atOnce.most = Math.max(atOnce.most, ++atOnce.now);
        await Promise.resolve();
        atOnce.now--;
        const color = pictures[src];
        if (!color) return null;
        const data = new Uint8ClampedArray(W * H * 4);
        for (let i = 0; i < W * H; i++) if (i % 5 !== 2) data.set([...color, 255], i * 4);
        return { data, width: W, height: H, natural: { width: 800, height: 320 } };
      },
    },
  }) as Memory;
  return { memory, read, disk, atOnce, coming };
}
