import { PickCard } from "@/components/pick-card";
import { PinHomeButton } from "@/components/pin-home-button";
import { Row } from "@/components/row";
import { useT } from "@/lib/i18n";
import { useAnilistBrowseState } from "@/lib/use-anilist-top";
import { useHarborSpotlight, withSpotlight } from "@/themes/harbor/spotlight-row";
import { AnimeRowStatus } from "./anime-row-status";

export function AnilistTrendingRow({
  browse,
}: {
  browse: ReturnType<typeof useAnilistBrowseState>;
}) {
  const t = useT();
  const spotlight = useHarborSpotlight({ featured: true });
  const { metas, loading, error, retry } = browse;
  if (metas.length === 0)
    return loading || error ? (
      <AnimeRowStatus title={t("Trending on AniList")} loading={loading} onRetry={retry} />
    ) : null;
  return (
    <div data-scroll-anchor="row:anilist-trending">
      <Row title={<AnilistTitle list="trending" />} scrollKey="anime:anilist-trending">
        {withSpotlight(spotlight, metas, (m, i) => (
          <PickCard key={`${m.id}-${i}`} meta={m} />
        ))}
      </Row>
    </div>
  );
}

export function AnilistTopRow() {
  const t = useT();
  const { metas, loading, error, retry } = useAnilistBrowseState("top");
  if (metas.length === 0)
    return loading || error ? (
      <AnimeRowStatus title={t("Top 100 on AniList")} loading={loading} onRetry={retry} />
    ) : null;
  return (
    <div data-scroll-anchor="row:anilist-top">
      <Row title={<AnilistTitle list="top100" />} scrollKey="anime:anilist-top">
        {metas.map((m, i) => (
          <PickCard key={`${m.id}-${i}`} meta={m} />
        ))}
      </Row>
    </div>
  );
}

export function AnilistTitle({ list }: { list: "trending" | "top100" }) {
  const t = useT();
  const name = list === "trending" ? "Trending on AniList" : "Top 100 on AniList";
  return (
    <span className="inline-flex items-center gap-2">
      {list === "trending" ? t("Trending on AniList") : t("Top 100 on AniList")}
      <PinHomeButton
        id={`anilist:${list}`}
        source="anilist"
        name={name}
        params={{ railKey: list }}
      />
    </span>
  );
}
