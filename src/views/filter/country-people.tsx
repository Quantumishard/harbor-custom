import { useT } from "@/lib/i18n";
import type { CountryFace, CountryPeople } from "@/lib/country-people";
import type { MetaFilter } from "@/lib/view";
import { PeopleRail } from "./brand-people";
import { filterKey } from "./filter-key";

export function CountryPeopleRails({
  filter,
  people,
}: {
  filter: MetaFilter & { kind: "country" };
  people: CountryPeople;
}) {
  const t = useT();
  const { name } = filter;
  const note = (p: CountryFace) => {
    if (p.local <= 0) return "";
    if (p.local === 1) return t("1 title from {name}", { name });
    return t("{n} titles from {name}", { n: p.local, name });
  };
  return (
    <>
      <PeopleRail
        title={t("Faces of {name}", { name })}
        kicker={t("The country's biggest names, ranked across their whole careers")}
        people={people.faces}
        scrollKey={`${filterKey(filter)}:faces`}
        note={note}
      />
      <PeopleRail
        title={t("Behind the camera")}
        kicker={t("The directors from {name}, ranked across their whole careers", { name })}
        people={people.directors}
        scrollKey={`${filterKey(filter)}:directors`}
        note={note}
      />
    </>
  );
}
