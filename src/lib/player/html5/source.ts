export function classifySource(src: { url: string; isLive?: boolean }) {
  const isLiveSrc = src.isLive === true;
  const bare = src.url.toLowerCase().split("?")[0];
  const lowerUrl = src.url.toLowerCase();
  const isHls =
    bare.endsWith(".m3u8") || lowerUrl.includes("m3u8") || lowerUrl.includes("/playlist/");
  const isTs =
    bare.endsWith(".ts") || (isLiveSrc && !isHls && !/\.(mp4|webm|mov|mkv|mpd)$/.test(bare));

  return { isLiveSrc, isTs, isHls };
}

export function processorEligible(url: string, source: ReturnType<typeof classifySource>) {
  return !source.isLiveSrc && !source.isHls && !source.isTs && /^https?:\/\//i.test(url);
}
