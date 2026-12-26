import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { isRtl, useT, useUiLanguage } from "@/lib/i18n";
import { horizontalScrollState } from "@/lib/horizontal-scroll";
import { FIND_ROW_PLACES, KEEP_ROW_PLACES, useViewActions } from "@/lib/view";
import { NavArrow } from "./nav-arrow";
import { isCovered } from "./row";

type DragState = {
  active: boolean;
  moved: boolean;
  startX: number;
  startScroll: number;
  pointerId: number;
};

const DRAG_THRESHOLD = 6;

export function ArrowedScrollRow({
  children,
  scrollKey,
  className = "",
}: {
  children: ReactNode;
  /** The name under which the app remembers how far the row was moved sideways. */
  scrollKey: string;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState>({
    active: false,
    moved: false,
    startX: 0,
    startScroll: 0,
    pointerId: 0,
  });
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const [grabbing, setGrabbing] = useState(false);
  const language = useUiLanguage();
  const rtl = isRtl(language);
  const { rememberRowScroll, recallRowScroll } = useViewActions();

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const find = () => {
      if (isCovered(el)) return;
      const place = recallRowScroll(scrollKey) ?? 0;
      const { position, rtl } = horizontalScrollState(el);
      if (Math.abs(place - position) >= 1) el.scrollLeft = place && rtl ? -place : place;
    };
    const keep = (e: Event) => {
      if (isCovered(el)) return;
      const place = horizontalScrollState(el).position;
      (e as CustomEvent<Map<string, number>>).detail.set(scrollKey, place);
    };
    find();
    window.addEventListener(FIND_ROW_PLACES, find);
    window.addEventListener(KEEP_ROW_PLACES, keep);
    return () => {
      window.removeEventListener(FIND_ROW_PLACES, find);
      window.removeEventListener(KEEP_ROW_PLACES, keep);
    };
  }, [scrollKey, recallRowScroll]);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const update = () => {
      const { position, max } = horizontalScrollState(el);
      setCanPrev(position > 2);
      setCanNext(max - position > 2);
    };
    const onScroll = () => {
      if (isCovered(el)) return;
      update();
      rememberRowScroll(scrollKey, horizontalScrollState(el).position);
    };
    update();
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, [language, scrollKey, rememberRowScroll]);

  const scroll = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const { rtl } = horizontalScrollState(el);
    el.scrollBy({ left: (rtl ? -dir : dir) * el.clientWidth * 0.85, behavior: "smooth" });
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.pointerType === "touch") return;
    const el = trackRef.current;
    if (!el) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startScroll: el.scrollLeft,
      pointerId: e.pointerId,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    const el = trackRef.current;
    if (!d.active || !el) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < DRAG_THRESHOLD) return;
    if (!d.moved) {
      d.moved = true;
      setGrabbing(true);
      try {
        el.setPointerCapture(d.pointerId);
      } catch {
        /* ignore */
      }
    }
    el.scrollLeft = d.startScroll - dx;
  };

  const endDrag = () => {
    const d = dragRef.current;
    const el = trackRef.current;
    if (!d.active) return;
    d.active = false;
    setGrabbing(false);
    if (d.moved && el) {
      try {
        el.releasePointerCapture(d.pointerId);
      } catch {
        /* ignore */
      }
    }
    if (d.moved) {
      // Block the next click so a drag-up on a card doesn't fire its onClick
      window.setTimeout(() => {
        dragRef.current.moved = false;
      }, 0);
    }
  };

  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current.moved) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return (
    <div className={`relative ${className}`}>
      <div
        ref={trackRef}
        data-tauri-drag-region="false"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={onClickCapture}
        className={`-my-3 flex gap-3 overflow-x-auto px-1 py-3 select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [overflow-anchor:none] [overscroll-behavior-x:contain] ${grabbing ? "cursor-grabbing" : "cursor-grab"}`}
        style={{ contain: "layout style", transform: "translateZ(0)" }}
      >
        {children}
      </div>
      <Arrow side="left" rtl={rtl} visible={canPrev} onClick={() => scroll(-1)} />
      <Arrow side="right" rtl={rtl} visible={canNext} onClick={() => scroll(1)} />
    </div>
  );
}

function Arrow({
  side,
  rtl,
  visible,
  onClick,
}: {
  side: "left" | "right";
  rtl: boolean;
  visible: boolean;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <NavArrow
      scrollsRow
      dir={side}
      onClick={onClick}
      label={t((side === "left") !== rtl ? "Scroll left" : "Scroll right")}
      tabIndex={visible ? 0 : -1}
      size={28}
      className={`absolute top-1/2 z-20 h-11 w-11 -translate-y-1/2 transition-opacity ${
        side === "left" ? "start-1" : "end-1"
      } ${visible ? "opacity-100" : "pointer-events-none opacity-0"}`}
    />
  );
}
