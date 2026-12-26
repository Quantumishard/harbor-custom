export function spotifyEmbed(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (url.hostname !== "open.spotify.com") return null;
  const match = /^\/(?:intl-[a-z]+\/)?(track|album|playlist|artist)\/([a-zA-Z0-9]{22})\/?$/.exec(
    url.pathname,
  );
  return match ? "https://open.spotify.com/embed/" + match[1] + "/" + match[2] : null;
}
