import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports } from "./helpers/module-dom.ts";

test("the other logos in the same language are kept for when the first cannot be read", () => {
  const noted: [string, string[]][] = [];
  const { pickLogo } = evaluateModule(
    "src/lib/providers/tmdb/tmdb-images.ts",
    quietImports({
      "@/lib/logo-look-memory": {
        noteOtherLogos: (src: string, others: string[]) => noted.push([src, others]),
      },
      "./tmdb-image-lang": {
        imageLangRanker: () => (iso: string | null) => ({ en: 2, sv: 1 })[iso ?? ""] ?? -1,
      },
      "./tmdb-image-rungs": { tmdbLogoUrl: (path?: string) => path && `w500${path}` },
    }),
  );
  const logo = (file_path: string, iso_639_1: string | null, vote_average: number) => ({
    file_path,
    iso_639_1,
    vote_average,
  });
  const picked = pickLogo([
    logo("/swedish.png", "sv", 9),
    logo("/second.png", "en", 4),
    logo("/first.png", "en", 6),
    logo("/third.svg", "en", 5),
    logo("/none.png", null, 10),
  ]);
  assert.equal(picked, "w500/first.png");
  assert.deepEqual(noted, [["w500/first.png", ["w500/second.png", "w500/third.svg"]]]);
});
