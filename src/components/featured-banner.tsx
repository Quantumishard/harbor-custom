import { useEffect, useRef, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import { useT } from "@/lib/i18n";
import { keysAreIn } from "@/lib/keyboard-navigation/geometry";
import { usePageInSight } from "@/lib/page-in-sight";
import { observe } from "@/lib/visibility";
import { BigCardStack } from "./featured-banner/big-card-stack";
import { Lightbox } from "./image-lightbox";
import { SidePanel } from "./featured-banner/side-panel";
import { Dots } from "./featured-banner/stepper";
import type { LightboxState } from "./featured-banner/types";

const ROTATE_MS = 14000;

export function FeaturedBanner({ items, loading }: { items: Meta[]; loading: boolean }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(true);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const pageInSight = usePageInSight();
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const hasLoadedRef = useRef(false);
  const populated = items.length > 0;
  if (populated) hasLoadedRef.current = true;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return observe(el, setInView);
  }, [populated]);

  useEffect(() => {
    if (paused || lightbox || !inView || !pageInSight || items.length < 2) return;
    const id = setInterval(() => {
      if (!keysAreIn(ref.current)) setActive((i) => (i + 1) % items.length);
    }, ROTATE_MS);
    return () => clearInterval(id);
  }, [paused, lightbox, inView, pageInSight, items.length]);

  useEffect(() => {
    if (active >= items.length && items.length > 0) setActive(items.length - 1);
  }, [items.length, active]);

  if (items.length === 0) {
    if (hasLoadedRef.current || !loading) return null;
    return (
      <section className="flex flex-col gap-5">
        <h2 className="font-display text-[28px] font-medium leading-tight tracking-tight text-ink">
          {t("Recommended")}
        </h2>
        <BannerSkeleton />
      </section>
    );
  }

  const safeActive = Math.min(active, items.length - 1);
  const current = items[safeActive];

  const goPrev = () => setActive((i) => (i - 1 + items.length) % items.length);
  const goNext = () => setActive((i) => (i + 1) % items.length);

  return (
    <section
      ref={ref}
      className="flex flex-col gap-5"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <h2 className="font-display text-[28px] font-medium leading-tight tracking-tight text-ink">
        {t("Recommended")}
      </h2>

      <div data-featured-layout className="grid grid-cols-[minmax(0,1fr)_320px] gap-4">
        <BigCardStack items={items} active={safeActive} onPrev={goPrev} onNext={goNext} />
        <SidePanel
          meta={current}
          activeIndex={safeActive}
          total={items.length}
          onOpenLightbox={setLightbox}
        />
      </div>

      <div className="harbor-step motion-reduce:animate-none">
        <Dots count={items.length} active={safeActive} onJump={setActive} />
      </div>

      {lightbox && (
        <Lightbox
          images={lightbox.images}
          startIndex={lightbox.startIndex}
          title={lightbox.title}
          onClose={() => setLightbox(null)}
        />
      )}
    </section>
  );
}

/** As high as the card and its dots, which follow, so that the page below does not jump up. */
function BannerSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <div data-featured-layout className="grid grid-cols-[minmax(0,1fr)_320px] gap-4">
        <div className="min-h-[420px] animate-pulse rounded-2xl bg-elevated/30" />
        <div data-featured-side className="animate-pulse rounded-2xl bg-elevated/25" />
      </div>
      <div className="h-1.5" />
    </div>
  );
}
