import { useMemo } from "react";
import { useSettings } from "@/lib/settings";
import type { MetaFilter } from "@/lib/view";
import { CinemetaFallback } from "./cinemeta-fallback";
import { filterKey } from "./filter-key";
import { RailSection } from "./rail-section";
import { railsForFilter } from "./rails-config";
import { SpotlightSection } from "./spotlight-section";
import { TopicSection } from "./topic-section";

export function Rails({ filter }: { filter: MetaFilter }) {
  const { settings } = useSettings();
  const rails = useMemo(() => railsForFilter(filter), [filter]);
  if (!settings.tmdbKey) {
    return <CinemetaFallback filter={filter} />;
  }
  return (
    <>
      {rails.map((r) => {
        const scrollKey = `${filterKey(filter)}:${r.id}`;
        if (r.kind === "spotlight") {
          return (
            <SpotlightSection
              key={r.id}
              spotlight={r.spotlight}
              genreId={r.genreId}
              scrollKey={scrollKey}
            />
          );
        }
        if (r.kind === "topic") {
          return (
            <TopicSection
              key={r.id}
              topic={r.topic}
              mediaType={r.mediaType}
              scrollKey={scrollKey}
            />
          );
        }
        return <RailSection key={r.id} filter={filter} rail={r} />;
      })}
    </>
  );
}
