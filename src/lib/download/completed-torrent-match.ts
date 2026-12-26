type CompletedCandidate = {
  status: string;
  startedAt: number;
  season: number | null;
  episode: number | null;
};

type TorrentRef = { infoHash: string; fileIdx: number } | null | undefined;

/**
 * Pick the finished download of a torrent file to play instead of streaming it.
 * With an episode hint, the recorded episode decides: an addon may send one file
 * index for every episode of a season pack, so a matching index alone only counts
 * for a download whose episode was never recorded.
 */
export function pickCompletedTorrentDownload<T extends CompletedCandidate>(
  items: Iterable<T>,
  refOf: (item: T) => TorrentRef,
  infoHash: string,
  fileIdx?: number,
  hint?: { season?: number | null; episode?: number | null },
): T | null {
  const key = infoHash.trim().toLowerCase();
  const sameTorrent = [...items]
    .filter((item) => item.status === "done" && refOf(item)?.infoHash === key)
    .sort((a, b) => b.startedAt - a.startedAt);
  const sameFile = (item: T) => fileIdx != null && refOf(item)?.fileIdx === fileIdx;
  if (hint?.season != null && hint.episode != null) {
    const episodeMatch = sameTorrent.find(
      (item) => item.season === hint.season && item.episode === hint.episode,
    );
    if (episodeMatch) return episodeMatch;
    return (
      sameTorrent.find((item) => sameFile(item) && (item.season == null || item.episode == null)) ??
      null
    );
  }
  if (fileIdx != null) return sameTorrent.find(sameFile) ?? null;
  return sameTorrent.length === 1 ? sameTorrent[0] : null;
}
