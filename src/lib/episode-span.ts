export type EpisodeSpan = { season: number; episode: number; episodeEnd: number };

// Range recognition is shared by parseEpisodeSpan and hasRejectedEpisodeSpan.
// A range is rejected only for cross-season, reversed, or equal endpoints;
// longer same-season ranges are valid spans.
type RangeMatch = { season: number; episode: number; episodeEnd: number; valid: boolean };

const RANGE_PATTERNS: Array<{
  pattern: RegExp;
  read: (match: RegExpExecArray) => {
    season: number;
    episode: number;
    episodeEnd: number;
    crossSeason: boolean;
  };
}> = [
  {
    // S01E01-S02E02, S01E01 - S01E02
    pattern: /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})\s*-\s*s(\d{1,3})[ ._-]*e(\d{1,4})(?!\d)/i,
    read: (m) => ({
      season: Number(m[1]),
      episode: Number(m[2]),
      episodeEnd: Number(m[4]),
      crossSeason: Number(m[1]) !== Number(m[3]),
    }),
  },
  {
    // S01E05E06, S01E05-E06, S01E05 - E06
    pattern: /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})[ ._-]*e(\d{1,4})(?!\d)/i,
    read: (m) => ({
      season: Number(m[1]),
      episode: Number(m[2]),
      episodeEnd: Number(m[3]),
      crossSeason: false,
    }),
  },
  {
    // S01E05-06: tight hyphen only, and the end must not continue into a
    // quality token such as 1080p.
    pattern: /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})-(\d{1,4})(?!\d|[a-z])/i,
    read: (m) => ({
      season: Number(m[1]),
      episode: Number(m[2]),
      episodeEnd: Number(m[3]),
      crossSeason: false,
    }),
  },
  {
    // 1x05-06: same compact rule.
    pattern: /(?:^|[^a-z0-9])(\d{1,3})x(\d{1,4})-(\d{1,4})(?!\d|[a-z])/i,
    read: (m) => ({
      season: Number(m[1]),
      episode: Number(m[2]),
      episodeEnd: Number(m[3]),
      crossSeason: false,
    }),
  },
];

const SINGLE_PATTERNS = [
  /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})(?!\d)/i,
  /(?:^|[^a-z0-9])(\d{1,3})x(\d{1,4})(?!\d)/i,
  /(?:^|[^a-z0-9])season[ ._-]*(\d{1,3})[ ._-]*(?:episode|ep)[ ._-]*(\d{1,4})(?!\d)/i,
];

function findRange(text: string): RangeMatch | null {
  for (const { pattern, read } of RANGE_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const r = read(match);
    const valid = !r.crossSeason && r.season > 0 && r.episode > 0 && r.episodeEnd > r.episode;
    return { season: r.season, episode: r.episode, episodeEnd: r.episodeEnd, valid };
  }
  return null;
}

export function parseEpisodeSpan(text: string): EpisodeSpan | null {
  const range = findRange(text);
  if (range) {
    return range.valid
      ? { season: range.season, episode: range.episode, episodeEnd: range.episodeEnd }
      : null;
  }
  for (const pattern of SINGLE_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const season = Number(match[1]);
    const episode = Number(match[2]);
    if (season > 0 && episode > 0) return { season, episode, episodeEnd: episode };
  }
  return null;
}

/**
 * True only when the text matched a range pattern that was rejected:
 * cross-season, reversed, or equal endpoints. Ordinary single episodes and the
 * title/quality numbers after them return false.
 */
export function hasRejectedEpisodeSpan(text: string): boolean {
  const range = findRange(text);
  return range != null && !range.valid;
}

export function episodeSpanContains(
  span: { season?: number | null; episode?: number | null; episodeEnd?: number | null },
  season: number,
  episode: number,
): boolean {
  return (
    span.season === season &&
    span.episode != null &&
    episode >= span.episode &&
    episode <= (span.episodeEnd ?? span.episode)
  );
}

export function episodeSpanLabel(span: {
  season: number;
  episode: number;
  episodeEnd?: number | null;
}): string {
  const start = String(span.episode).padStart(2, "0");
  const end = span.episodeEnd ?? span.episode;
  return `S${String(span.season).padStart(2, "0")}E${start}${end > span.episode ? `–E${String(end).padStart(2, "0")}` : ""}`;
}
