export function posterTitleHeight(scale: number) {
  return Math.max(36, 26 * scale * 1.375);
}

export function posterTitle(
  title: string,
  scale: number,
  kids = false,
  reason?: string,
  reasonDetail?: string,
  reserveFriendRow = false,
) {
  return (
    <div
      data-poster-title
      className="flex min-h-9 flex-col justify-end"
      style={!kids && reserveFriendRow ? { height: posterTitleHeight(scale) } : undefined}
    >
      <p
        style={{ fontSize: `${(kids ? 15 : 13) * scale}px` }}
        className={
          kids
            ? "line-clamp-2 text-[15px] font-bold leading-snug text-[#0e3a43]"
            : `${reason && !kids ? "line-clamp-1" : "line-clamp-2"} text-[13px] font-medium leading-snug text-ink`
        }
      >
        {title}
      </p>
      {reason && !kids && (
        <p className="line-clamp-1 text-[11px] leading-tight text-ink-subtle" title={reasonDetail}>
          {reason}
        </p>
      )}
    </div>
  );
}
