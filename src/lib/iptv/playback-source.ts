import type { IptvChannel } from "./types";
import type { PlayerSrc } from "../view";
import { t } from "@/lib/i18n";
import { headersFromChannel } from "./channel-headers";

/** The story of a channel, which has none of its own. */
export function describeLiveChannel({ group }: IptvChannel): string {
  return group ? t("Live channel: {group}", { group }) : t("Live channel");
}

/** Shared by Live TV and Sports: the same URL, headers and native-engine policy. */
export function liveChannelSource(
  channel: IptvChannel,
  subtitle = channel.group ?? "Live",
  liveProgram?: string,
): PlayerSrc {
  return {
    meta: {
      id: `iptv:${channel.id}`,
      type: "tv",
      name: channel.name,
      poster: channel.logo ?? undefined,
      logo: channel.logo ?? undefined,
      background: channel.logo ?? undefined,
      description: describeLiveChannel(channel),
      releaseInfo: "Live",
    },
    url: channel.url,
    title: channel.name,
    subtitle,
    notWebReady: true,
    isLive: true,
    headers: headersFromChannel(channel),
    liveProgram,
  };
}
