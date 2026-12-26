// Keep samples outside the library, playback queue, and connected services.
export const previewAlbums = [
  ["Northbound", "Signal Park", "Platform Five", "Night Train", "Arrival"],
  ["Low Tide", "Mira Coast", "Salt", "Wading", "Seaglass"],
  ["Night Drive", "After Eight", "Ignition", "Passing Lights", "Mile Marker"],
  ["Paper Planes", "Juniper Lane", "Fold", "Take Off", "Windward"],
  ["Overlook", "Cedar Peak", "Trailhead", "Stone Steps", "Summit"],
  ["Daybreak", "Solstice", "First Light", "Morning Haze", "Golden Hour"],
].map(([title, artist, ...tracks]) => ({
  item: {
    kind: "album" as const,
    id: title,
    connectorId: "preview",
    title,
    artist,
    artwork: "",
    trackCount: tracks.length,
  },
  tracks,
}));

export function searchPreviewAlbums(query: string, limit: number) {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed || limit <= 0) return [];
  const words = trimmed.split(/\s+/);
  return previewAlbums
    .filter(({ item, tracks }) => {
      const text = [item.title, item.artist, ...tracks].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .slice(0, limit);
}
