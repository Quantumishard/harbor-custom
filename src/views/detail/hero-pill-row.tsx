import type { ReactNode } from "react";

/**
 * The pills under a title. `late` holds what is looked up after the page is there (the length and
 * the ratings). Where the row is too narrow for everything, that has a line of its own from the
 * start: breaking the row only once it comes lifted the title and the pills while one was reading.
 */
export function HeroPillRow({
  children,
  late,
  awards,
}: {
  children: ReactNode;
  late: ReactNode;
  awards?: ReactNode;
}) {
  return (
    <div className="@container/pills relative mt-6">
      <div
        data-detail-pills
        data-hero-pills=""
        className={`flex min-h-8 flex-wrap items-center gap-3 text-[13px] font-medium text-ink-muted ${
          awards ? "pe-[240px]" : "max-w-3xl"
        }`}
      >
        <div className="contents @max-[840px]/pills:flex @max-[840px]/pills:w-full @max-[840px]/pills:flex-wrap @max-[840px]/pills:items-center @max-[840px]/pills:gap-3">
          {children}
        </div>
        <div className="contents @max-[840px]/pills:flex @max-[840px]/pills:min-h-8 @max-[840px]/pills:w-full @max-[840px]/pills:flex-wrap @max-[840px]/pills:items-center @max-[840px]/pills:gap-3">
          {late}
        </div>
      </div>
      {awards && (
        <div
          data-detail-awards
          className="absolute end-0 bottom-0 flex translate-y-4 flex-col items-end gap-1.5"
        >
          {awards}
        </div>
      )}
    </div>
  );
}
