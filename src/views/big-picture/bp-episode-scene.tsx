import { episodeTile, EPISODE_COUNTDOWN_CLASS } from "./detail/bp-episode-card";
import { useReleaseLabel, releaseTime } from "@/components/episode-release-countdown";
import { episodeReleaseCountdown } from "@/lib/episode-release-countdown";
import type { ReactNode } from "react";
import { routeKey, useBigPictureRoute } from "@/lib/big-picture";
import { SceneHome } from "../home/scene-home";
import type { SceneItem } from "../home/scene-model";
import { useBpT } from "./bp-i18n";

export function BpEpisodeScene({
  items,
  scope,
  start,
  heading,
  children,
  anime = false,
}: {
  items: SceneItem[];
  scope: string;
  start: number;
  heading: ReactNode;
  children: () => ReactNode;
  anime?: boolean;
}) {
  const t = useBpT();
  const route = routeKey(useBigPictureRoute());
  const upcoming = items.some(({ episode }) => episodeReleaseCountdown(episode?.airDate));
  const label = useReleaseLabel(upcoming);
  return (
    <SceneHome
      picture
      catalog="detail"
      inline={{ scope: JSON.stringify([route, "episodes", anime, scope]), heading }}
      rows={[
        {
          key: "episodes",
          title: t("Episodes"),
          items: upcoming
            ? items.map((item) => {
                const ep = item.episode;
                const countdown = label(ep?.airDate);
                return ep && countdown ? { ...item, episode: { ...ep, countdown } } : item;
              })
            : items,
          wide: true,
          ranked: false,
          episodes: { anime, start },
          template(item) {
            const ep = item.episode!;
            return episodeTile({
              anime,
              title: item.meta.name,
              tag: ep.tag,
              facts: ep.facts,
              synopsis: ep.synopsis,
              filler: ep.filler,
              footer: releaseTime(ep.airDate, ep.countdown, EPISODE_COUNTDOWN_CLASS),
            });
          },
        },
      ]}
    >
      {children}
    </SceneHome>
  );
}
