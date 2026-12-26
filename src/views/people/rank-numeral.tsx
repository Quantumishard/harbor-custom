type NumeralSize = "featured" | "dense";

const STROKE: Record<NumeralSize, string> = {
  featured: "2px",
  dense: "1.5px",
};

/** Room for the widest number of every size below (three digits), so all photos stand on one line. */
const COLUMN = "clamp(46px, 5.9cqi, 75px)";

function fontSize(size: NumeralSize, digits: number): string {
  if (size === "featured") {
    if (digits <= 1) return "clamp(56px, 7cqi, 92px)";
    return "clamp(44px, 5.5cqi, 72px)";
  }
  if (digits <= 2) return "clamp(36px, 4.4cqi, 58px)";
  return "clamp(28px, 3.6cqi, 46px)";
}

export function RankNumeral({ rank, size }: { rank: number; size: NumeralSize }) {
  return (
    <span className="flex shrink-0 justify-end" style={{ width: COLUMN }}>
      <span
        aria-hidden
        className="pointer-events-none block select-none leading-none tabular-nums text-transparent"
        style={{
          fontFamily: "var(--font-rank)",
          fontWeight: 600,
          fontSize: fontSize(size, String(rank).length),
          letterSpacing: "-0.01em",
          WebkitTextStroke: `${STROKE[size]} var(--color-ink-muted)`,
        }}
      >
        {rank}
      </span>
    </span>
  );
}
