import { useLayoutEffect, useRef, useState } from "react";
import { AwardLogo, laurelColorFor } from "@/components/icons/award-logo";
import { Laurel } from "@/components/icons/laurel";
import { awardHeadline, nominationsLine, winsLine } from "@/lib/award-words";
import { scrollToDetailSection } from "@/lib/section-scroll";
import { useT } from "@/lib/i18n";

type HeroTier = "full" | "compact" | "hidden";

export function HeroAwardsCorner({
  summary,
  inline,
  interactive = true,
  onDark,
  className,
}: {
  summary: { type: string; wins: number; nominations: number }[];
  inline?: boolean;
  interactive?: boolean;
  onDark?: boolean;
  className?: string;
}) {
  const t = useT();
  const ref = useRef<HTMLElement | null>(null);
  const [tier, setTier] = useState<HeroTier>("full");
  useLayoutEffect(() => {
    const host = ref.current?.offsetParent as HTMLElement | null;
    if (!host) return;
    const check = () => setTier(host.clientWidth >= 900 ? "full" : "compact");
    check();
    const ro = new ResizeObserver(check);
    ro.observe(host);
    return () => ro.disconnect();
  }, [inline]);

  const top = summary[0];
  if (!top || tier === "hidden") return null;
  const compact = tier === "compact";
  const lines: string[] = [];
  for (const item of summary) {
    if (item.wins > 0) {
      const wins = winsLine(item.type, item.wins);
      lines.push(item.nominations > 0 ? `${wins} · ${nominationsLine(t, item.nominations)}` : wins);
    } else if (item.nominations > 0) {
      lines.push(nominationsLine(t, item.nominations, item.type));
    }
  }
  if (lines.length === 0) return null;
  const won = top.wins > 0;
  const detailed = inline || !compact;
  const headline = awardHeadline(t, top.type, won, !detailed);
  const laurelTint = laurelColorFor(top.type);
  const positionCls = className ?? (inline ? "max-w-md" : "absolute bottom-14 end-12 max-w-[44%]");
  const content = (
    <>
      <span
        className="shrink-0 text-accent transition-transform duration-200 group-hover:scale-105"
        style={laurelTint ? { color: laurelTint } : undefined}
      >
        {won ? (
          <Laurel size={compact ? 48 : 68}>
            <AwardLogo type={top.type} size={compact ? 18 : 24} />
          </Laurel>
        ) : (
          <span className="opacity-80">
            <AwardLogo type={top.type} size={compact ? 22 : 28} />
          </span>
        )}
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <span
          data-harbor-award-line
          className={`truncate font-semibold uppercase tracking-[0.18em] ${onDark ? "text-white/90" : "text-ink/90"} ${compact ? "text-[9.5px]" : "text-[10.5px]"}`}
        >
          {headline}
        </span>
        {detailed && (
          <div
            className={`flex flex-col gap-0.5 text-[13px] font-medium leading-snug ${onDark ? "text-white/90" : "text-ink/90"}`}
          >
            {lines.map((l) => (
              <span key={l} className="truncate">
                {l}
              </span>
            ))}
          </div>
        )}
      </div>
    </>
  );

  if (!interactive) {
    return (
      <div
        ref={(el) => {
          ref.current = el;
        }}
        title={lines.join(" · ")}
        className={`flex items-center gap-3 rounded-2xl px-3 py-2 text-end ${positionCls}`}
      >
        {content}
      </div>
    );
  }

  return (
    <button
      ref={(el) => {
        ref.current = el;
      }}
      type="button"
      data-hero-awards
      title={lines.join(" · ")}
      onClick={(e) => {
        e.stopPropagation();
        scrollToDetailSection("awards", "awards-section");
      }}
      className={`group flex items-center gap-3 rounded-2xl px-3 py-2 text-end transition-all duration-200 hover:-translate-y-0.5 hover:bg-canvas/45 ${positionCls}`}
    >
      {content}
    </button>
  );
}
