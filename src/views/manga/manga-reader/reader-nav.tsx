import { NavArrow } from "@/components/nav-arrow";
import { useT } from "@/lib/i18n";
import type { ReaderNavPos } from "./reader-types";

const SIZE = "h-12 w-12";
const INSET = { left: "left-3", right: "right-3" };

/** The button on the side where the next page lies turns to the next page. */
export function ReaderNav({
  pos,
  nextLeft,
  onPrev,
  onNext,
}: {
  pos: ReaderNavPos;
  nextLeft: boolean;
  onPrev: () => void;
  onNext: () => void;
}) {
  const t = useT();
  const prevSide = nextLeft ? "right" : "left";
  const nextSide = nextLeft ? "left" : "right";
  if (pos === "sides") {
    return (
      <>
        <NavArrow
          dir={prevSide}
          physical
          onClick={onPrev}
          label={t("Previous page")}
          className={`fixed ${INSET[prevSide]} top-1/2 z-[90] -translate-y-1/2 ${SIZE}`}
        />
        <NavArrow
          dir={nextSide}
          physical
          onClick={onNext}
          label={t("Next page")}
          className={`fixed ${INSET[nextSide]} top-1/2 z-[90] -translate-y-1/2 ${SIZE}`}
        />
      </>
    );
  }
  if (pos === "bottom") {
    return (
      <div
        dir={nextLeft ? "rtl" : "ltr"}
        className="fixed inset-x-0 bottom-28 z-[90] flex justify-center gap-4"
      >
        <NavArrow
          dir={prevSide}
          physical
          onClick={onPrev}
          label={t("Previous page")}
          className={SIZE}
        />
        <NavArrow
          dir={nextSide}
          physical
          onClick={onNext}
          label={t("Next page")}
          className={SIZE}
        />
      </div>
    );
  }
  const side = pos === "stack-bl" ? "start-6" : "end-6";
  return (
    <div className={`fixed bottom-40 z-[90] flex flex-col gap-1 ${side}`}>
      <NavArrow dir="up" onClick={onPrev} label={t("Previous page")} className={SIZE} />
      <NavArrow dir="down" onClick={onNext} label={t("Next page")} className={SIZE} />
    </div>
  );
}
