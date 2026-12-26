import { AWARD_CATALOG } from "@/lib/awards-catalog";
import { bidiIsolate } from "@/lib/bidi";
import type { AwardType } from "@/lib/providers/wikidata";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** "Academy Award Winner". The name of an award stays as it is in every language. */
export function awardHeadline(t: Translate, type: string, won: boolean, short: boolean): string {
  if (short) return won ? t("Award Winner") : t("Award Nominee");
  return awardWonBy(t, headlineFor(type), won);
}

export function awardWonBy(t: Translate, name: string, won = true): string {
  const award = bidiIsolate(name);
  return won ? t("{award} Winner", { award }) : t("{award} Nominee", { award });
}

export const winsLine = (type: string, wins: number): string =>
  bidiIsolate(`${wins} ${awardNoun(type, wins)}`);

export function nominationsLine(t: Translate, count: number, type?: string): string {
  if (!type)
    return bidiIsolate(
      count === 1 ? t("{count} nomination", { count }) : t("{count} nominations", { count }),
    );
  const award = bidiIsolate(awardNoun(type, 1));
  return bidiIsolate(
    count === 1
      ? t("{count} {award} nomination", { count, award })
      : t("{count} {award} nominations", { count, award }),
  );
}

function awardNoun(type: string, n: number): string {
  const plural = n === 1 ? "" : "s";
  switch (type) {
    case "oscar":
      return `Oscar${plural}`;
    case "emmy":
      return `Emmy${n === 1 ? "" : "s"}`;
    case "bafta":
      return `BAFTA${plural}`;
    case "golden_globe":
      return `Golden Globe${plural}`;
    case "sag":
      return `SAG Award${plural}`;
    case "critics_choice":
      return `Critics' Choice Award${plural}`;
    case "cannes":
      return `Cannes Award${plural}`;
    case "venice":
      return `Venice Award${plural}`;
    case "berlin":
      return `Berlin Award${plural}`;
    default: {
      const base = AWARD_CATALOG[type as AwardType]?.shorthand;
      return base ? `${base} Award${plural}` : `Award${plural}`;
    }
  }
}

function headlineFor(type: string): string {
  switch (type) {
    case "oscar":
      return "Academy Award";
    case "emmy":
      return "Primetime Emmy";
    case "bafta":
      return "BAFTA";
    case "golden_globe":
      return "Golden Globe";
    case "sag":
      return "SAG Award";
    case "cannes":
      return "Cannes";
    case "venice":
      return "Venice";
    case "berlin":
      return "Berlin";
    case "critics_choice":
      return "Critics' Choice";
    default:
      return AWARD_CATALOG[type as AwardType]?.shorthand ?? "Award";
  }
}
