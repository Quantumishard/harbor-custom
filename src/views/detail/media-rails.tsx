import { memo } from "react";
import { PickCard } from "@/components/pick-card";
import { Row } from "@/components/row";
import type { Meta } from "@/lib/cinemeta";
import { useT } from "@/lib/i18n";
import type { AnimeCharacter } from "@/lib/providers/anime-characters";
import type { CastEntry } from "@/lib/providers/tmdb";
import { CastCard } from "./cast-card";
import { CharacterCard } from "./character-card";
import type { GraphReason } from "./use-graph-reasons";

export const DetailCastRail = memo(function DetailCastRail({
  cast,
  scrollKey,
}: {
  cast: CastEntry[];
  scrollKey: string;
}) {
  const t = useT();
  return (
    <Row title={t("Cast · {n}", { n: cast.length })} min={128} scrollKey={scrollKey}>
      {cast.map((entry, index) => (
        <CastCard key={`${entry.id}-${index}`} cast={entry} />
      ))}
    </Row>
  );
});

export const DetailProviderCastRail = memo(function DetailProviderCastRail({
  cast,
  scrollKey,
}: {
  cast: string[];
  scrollKey: string;
}) {
  const t = useT();
  return (
    <Row title={t("Cast · {n}", { n: cast.length })} min={128} scrollKey={scrollKey}>
      {cast.map((name, index) => (
        <CastCard
          key={`${name}-${index}`}
          cast={{ id: 0, name, character: "", profilePath: null, order: index }}
        />
      ))}
    </Row>
  );
});

export const DetailCharacterRail = memo(function DetailCharacterRail({
  characters,
  scrollKey,
}: {
  characters: AnimeCharacter[];
  scrollKey: string;
}) {
  const t = useT();
  return (
    <Row title={t("Characters · {n}", { n: characters.length })} min={128} scrollKey={scrollKey}>
      {characters.map((character) => (
        <CharacterCard key={character.id} character={character} />
      ))}
    </Row>
  );
});

export const DetailRecommendationRail = memo(function DetailRecommendationRail({
  title,
  items,
  reasons,
  controls,
  scrollKey,
}: {
  title: string;
  items: Meta[];
  reasons?: Map<string, GraphReason>;
  controls?: React.ReactNode;
  scrollKey: string;
}) {
  return (
    <Row
      title={title}
      scrollKey={scrollKey}
      headerDescription={controls}
      placeholder={controls && !items.length ? <span /> : undefined}
      scrollAnchorKey={controls ? items[0]?.id : undefined}
    >
      {items.map((item) => (
        <PickCard
          key={item.id}
          meta={item}
          reason={reasons?.get(item.id)?.label}
          reasonDetail={reasons?.get(item.id)?.detail}
        />
      ))}
    </Row>
  );
});
