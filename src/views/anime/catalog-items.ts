import { awardFranchiseKey } from "@/lib/anime-awards";
import type { Meta } from "@/lib/cinemeta";
import { animeFranchiseKey, stripFranchiseSuffix } from "@/lib/providers/jikan";
import { EMPTY_ROW, SPECS, type RowPool, type RowState } from "./anime-rows";

// Keep immutable provider items stable for the scene's item cache when
// another row arrives. Only titles with a stripped suffix need a copy.
const cleanedMetas = new WeakMap<Meta, Meta>();
export function cleanMeta(m: Meta): Meta {
  const existing = cleanedMetas.get(m);
  if (existing) return existing;
  const cleaned = stripFranchiseSuffix(m.name);
  if (cleaned === m.name) return m;
  const copy = { ...m, name: cleaned };
  cleanedMetas.set(m, copy);
  return copy;
}

// Only seed titles reachable elsewhere. Standard has an interactive hero,
// while the Big Picture billboard leaves selection to the shelves.
export function filterSpecRows(
  rowsByKey: Record<string, RowState>,
  topPicks: readonly Meta[],
  hero?: readonly Meta[],
): Record<string, RowState> {
  const seeded = new Set<string>();
  for (const m of topPicks) seeded.add(animeFranchiseKey(m.name));
  if (hero) for (const m of hero) seeded.add(animeFranchiseKey(m.name));
  const pools: Record<RowPool, Set<string>> = {
    general: new Set(seeded),
    era: new Set(seeded),
    genre: new Set(seeded),
  };
  const out: Record<string, RowState> = {};
  for (const spec of SPECS) {
    const row = rowsByKey[spec.key];
    if (!row) {
      out[spec.key] = EMPTY_ROW;
      continue;
    }
    if (spec.key === "upcoming" || !row.ready) {
      out[spec.key] = row;
      continue;
    }
    const seen = pools[spec.pool ?? "general"];
    const metas: Meta[] = [];
    for (const m of row.metas) {
      const cleaned = cleanMeta(m);
      const fk = cleaned.name.toLowerCase();
      if (seen.has(fk)) continue;
      seen.add(fk);
      metas.push(cleaned);
    }
    out[spec.key] = { ...row, metas };
  }
  return out;
}

// Each arriving provider reuses most of the previous rows. Avoid walking
// their titles through the award normalization rules on every merge.
const awardKeys = new WeakMap<Meta, string>();
export function awardKey(meta: Meta) {
  let key = awardKeys.get(meta);
  if (key === undefined) {
    key = awardFranchiseKey(meta.name);
    awardKeys.set(meta, key);
  }
  return key;
}
