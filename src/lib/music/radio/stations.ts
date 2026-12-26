import { isPublicNetworkHost } from "../../subtitles/provider-url";
import type { MusicTrack } from "../types";

export type Station = {
  stationuuid: string;
  name: string;
  url: string;
  favicon: string;
  country: string;
  tags: string;
};

export type RadioSearch = { name?: string; country?: string; tag?: string };

export function stationPath({ name, country, tag }: RadioSearch): string {
  const params = new URLSearchParams({
    hidebroken: "true",
    order: "clickcount",
    reverse: "true",
    limit: "100",
  });
  if (name?.trim()) params.set("name", name.trim());
  if (country) {
    params.set("country", country);
    params.set("countryExact", "true");
  }
  if (tag) {
    params.set("tag", tag);
    params.set("tagExact", "true");
  }
  return `stations/search?${params}`;
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function publicUrl(value: unknown): string {
  const raw = clean(value);
  if (!/^https:\/\/[^/]/i.test(raw) || /[\s\\]/.test(raw)) return "";
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/\.$/, "");
    if (
      url.username ||
      url.password ||
      (!host.includes(".") && !host.includes(":")) ||
      !isPublicNetworkHost(host)
    )
      return "";
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

export function stations(data: unknown): Station[] {
  if (!Array.isArray(data)) return [];
  const ids = new Set<string>();
  const streams = new Set<string>();
  const result: Station[] = [];
  for (const row of data) {
    if (!row || row.lastcheckok === 0 || row.lastcheckok === false || row.lastcheckok === "0")
      continue;
    const stationuuid = clean(row.stationuuid);
    const name = clean(row.name);
    const url = publicUrl(row.url_resolved) || publicUrl(row.url);
    if (!/^[\w-]{1,80}$/.test(stationuuid) || !name || !url) continue;
    if (ids.has(stationuuid) || streams.has(url)) continue;
    ids.add(stationuuid);
    streams.add(url);
    result.push({
      stationuuid,
      name,
      url,
      favicon: publicUrl(row.favicon),
      country: clean(row.country),
      tags: clean(row.tags),
    });
  }
  return result;
}

export function stationTrack(station: Station): MusicTrack {
  return {
    id: `radio:${station.stationuuid}`,
    connectorId: "radio",
    title: station.name,
    artist: [station.country, ...station.tags.split(",").slice(0, 2)].filter(Boolean).join(" · "),
    artwork: station.favicon,
    playbackUrl: station.url,
    durationSeconds: 0,
    durationLabel: "",
  };
}

export function toggleFavorite(saved: Station[], station: Station): Station[] {
  const rest = saved.filter((item) => item.stationuuid !== station.stationuuid);
  return rest.length === saved.length ? stations([station, ...rest]) : rest;
}
