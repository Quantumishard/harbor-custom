import { TitleLogo } from "@/components/title-logo";
import { Check, Plus, TrendingUp } from "lucide-react";
import { Play } from "@/components/icons/play-filled";
import {
  type CSSProperties,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useArtFallback } from "./anime-hero-art-fallback";
import { NavArrow } from "@/components/nav-arrow";
import { PopIcon } from "@/components/pop-icon";
import { HeroBackdrop } from "./hero-backdrop";
import { heroSlideIndices } from "./anime-hero/slide-window";
import { HeroPips } from "./anime-hero/hero-pips";
import { HeroSlideBadges } from "./anime-hero/hero-slide-badges";
import { HeroMangaAdaptation } from "./anime-hero/hero-manga-adaptation";
import { awardSourceMeta, findTopAward, parseAwardYear } from "@/lib/anime-awards";
import { useAwardMasterVersion } from "@/lib/anime-awards-source";
import { useAwardIcon } from "@/lib/award-icons";
import type { Meta } from "@/lib/cinemeta";
import { isSaved, toggleSaved } from "@/lib/feed";
import { useT } from "@/lib/i18n";
import { useMalRating } from "@/lib/mal-rating";
import { isTvBuild } from "@/lib/platform";
import { useSettings } from "@/lib/settings";
import { getTitleLogo, useTitleLogo } from "@/lib/title-logo";
import { useViewActions } from "@/lib/view";
import { useHeroContext } from "@/lib/context-menu";
import { keysAreIn } from "@/lib/keyboard-navigation/geometry";
import { usePageInSight } from "@/lib/page-in-sight";
import { observe } from "@/lib/visibility";
import { useHeroLogos } from "./anime-hero/use-hero-logos";
import { MalLogo } from "./icons/mal-logo";
import { FeedFaces } from "./catalog/catalog-faces";
import { FeedShelf } from "./feed-shelf";
import { Row, RowSkeletonCard } from "./row";
import { useHarborSpotlight } from "@/themes/harbor/spotlight-row";
import { useHarborRows } from "@/themes/harbor/use-harbor-rows";

const ROTATE_MS = 14000;
const FADE_MS = 700;
const SWIPE_PX = 40;

export function AnimeHero({
  slides,
  topPicks,
  picksEnded,
  picksTitle,
  trendingSource,
  topBleed = true,
}: {
  slides: Meta[];
  /** Null once the row has been moved out of the banner. */
  topPicks: Meta[] | null;
  /** What is missing from the picks now does not come. */
  picksEnded: boolean;
  picksTitle: string;
  trendingSource: (meta: Meta) => string;
  topBleed?: boolean;
}) {
  const { openMeta } = useViewActions();
  const { settings } = useSettings();
  const t = useT();
  const harborRows = useHarborRows();
  const spotlight = useHarborSpotlight({ personal: true });
  useAwardMasterVersion();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(true);
  const pageInSight = usePageInSight();
  const [savedTick, setSavedTick] = useState(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const n = slides.length;
  const showPicks = !!topPicks && (topPicks.length > 0 || !picksEnded);
  const windowIdx = useMemo(() => heroSlideIndices(n, active, isTvBuild() ? 1 : 3), [active, n]);
  const windowSlides = useMemo(() => windowIdx.map((i) => slides[i]), [slides, windowIdx]);
  const logos = useHeroLogos(windowSlides, settings);
  const scene = !!useContext(FeedFaces);
  const backdrops = useMemo(
    () =>
      windowSlides.map((m, slot) => {
        const i = windowIdx[slot];
        if (!m.background && !m.poster) return null;
        return (
          <div
            key={m.id}
            aria-hidden={i !== active}
            className="absolute inset-0"
            style={{
              opacity: i === active ? 1 : 0,
              transition: `opacity ${FADE_MS}ms cubic-bezier(0.32, 0.72, 0.24, 1)`,
            }}
          >
            <HeroBackdrop
              url={m.background ?? m.poster ?? ""}
              fallbacks={m.poster ? [m.poster] : []}
              objectPosition="75% center"
              openingScene={scene && i === active}
            />
          </div>
        );
      }),
    [windowSlides, windowIdx, active, scene],
  );

  useEffect(() => {
    if (slides.length === 0) return;
    const el = document.getElementById("anime-hero-section");
    if (!el) return;
    return observe(el, setInView);
  }, [slides.length]);

  useEffect(() => {
    if (paused || !inView || !pageInSight || slides.length < 2) return;
    const id = setInterval(() => {
      if (keysAreIn(document.getElementById("anime-hero-section"))) return;
      setActive((i) => (i + 1) % slides.length);
    }, ROTATE_MS);
    return () => clearInterval(id);
  }, [paused, inView, pageInSight, slides.length]);

  useEffect(() => {
    if (active >= slides.length && slides.length > 0) setActive(0);
  }, [slides.length, active]);

  const malRating = useMalRating(slides[active]);
  const pinnedLogo = useTitleLogo(slides[active]?.id);
  const titleHeight = useRef(0);
  const contextMeta = slides[active] ?? slides[0];
  const onContextMenu = useHeroContext(contextMeta, contextMeta?.background || contextMeta?.poster);
  if (slides.length === 0) return null;

  const current = slides[active] ?? slides[0];
  if (!current) return null;
  const logo = pinnedLogo ?? logos[current.id] ?? current.logo;
  const saved = isSaved(current.id);
  const trending = trendingSource(current);

  const next = () => setActive((i) => (i + 1) % slides.length);
  const prev = () => setActive((i) => (i - 1 + slides.length) % slides.length);
  const onTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches.length === 1 ? e.touches[0] : null;
    touchStart.current = touch && { x: touch.clientX, y: touch.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || slides.length < 2) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    if (dx < 0 !== rtl) next();
    else prev();
  };

  return (
    <section
      id="anime-hero-section"
      onContextMenu={onContextMenu}
      className={`group relative harbor-hero-bleed ${topBleed ? "harbor-hero-bleed-top" : ""}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="absolute inset-0 z-0 overflow-hidden">
        {backdrops}
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-r rtl:bg-gradient-to-l from-[var(--color-canvas)] from-0% via-[color-mix(in_oklch,var(--color-canvas),transparent_50%)] via-55% to-[color-mix(in_oklch,var(--color-canvas),transparent_92%)] to-100%"
        />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-[60%]"
          style={{
            background:
              "linear-gradient(to top, var(--color-canvas), color-mix(in oklch, var(--color-canvas), transparent 60%) 50%, transparent)",
          }}
        />
      </div>

      {/* Loaded ahead like the pictures above. Some hosts forbid the browser to keep a logo, so it
          has to stay on the page until its slide comes. */}
      {windowSlides.map((m) => {
        const src = getTitleLogo(m.id) ?? logos[m.id] ?? m.logo;
        return src ? <img key={m.id} src={src} alt="" hidden /> : null;
      })}

      <div
        data-anime-hero-copy
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => (touchStart.current = null)}
        className="relative z-10 flex min-h-[520px] items-end px-20 pt-24 pb-10"
      >
        <div
          data-harbor-over-art
          className="flex max-w-[520px] flex-col gap-5"
          style={{ transition: `opacity ${FADE_MS}ms ease-out` }}
        >
          <CrunchyrollBadge
            name={current.name}
            year={parseAwardYear(current.releaseInfo)}
            id={current.id}
          />
          {!findTopAward(current.name, parseAwardYear(current.releaseInfo), current.id) &&
            trending && <TrendingBadge source={trending} />}
          {/* As tall as the logo may get, so the lines above it stay put when it arrives. */}
          <div className="flex min-h-[120px] items-end">
            <HeroLogo key={current.id} title={current.name} logo={logo} height={titleHeight} />
          </div>
          <HeroTags meta={current} />
          {current.description && (
            <p className="line-clamp-3 text-[14.5px] leading-relaxed text-ink-muted">
              {current.description}
            </p>
          )}
          <div data-harbor-hero-actions className="mt-1 flex items-center gap-3">
            <button
              type="button"
              data-tv-initial-focus
              onClick={() => openMeta(current)}
              className="flex h-12 items-center gap-2.5 rounded-full bg-ink px-7 text-[15px] font-semibold text-canvas transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98]"
            >
              <Play size={18} fill="currentColor" />
              {t("Start Watching")}
            </button>
            <button
              type="button"
              onClick={() => {
                toggleSaved(current.id);
                setSavedTick((t) => t + 1);
              }}
              aria-label={saved ? t("Remove from saved") : t("Save for later")}
              aria-pressed={saved}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-[transform,background-color] duration-200 active:scale-[0.98] ${
                saved
                  ? "bg-ink/15 text-ink hover:bg-ink/20"
                  : "bg-canvas/80 text-ink hover:bg-canvas/95"
              }`}
            >
              <PopIcon
                active={saved}
                activeIcon={<Check size={18} strokeWidth={2.4} />}
                inactiveIcon={<Plus size={18} strokeWidth={2} />}
              />
            </button>
            <span className="ms-1 hidden items-center gap-1.5 text-[13px] text-ink-muted sm:inline-flex">
              {malRating && (
                <>
                  <MalLogo className="h-[12px] w-auto text-ink-muted" />
                  <span className="font-semibold text-ink">{malRating}</span>
                </>
              )}
            </span>
          </div>
        </div>
      </div>

      {slides.length > 1 && (
        <>
          <NavArrow
            dir="left"
            onClick={prev}
            label={t("Previous")}
            size={38}
            className="harbor-anime-hero-arrow absolute start-2 top-1/2 z-30 h-14 w-14 -translate-y-1/2 opacity-25 transition-opacity group-hover:opacity-100"
          />
          <NavArrow
            dir="right"
            onClick={next}
            label={t("Next")}
            size={38}
            className="harbor-anime-hero-arrow absolute end-2 top-1/2 z-30 h-14 w-14 -translate-y-1/2 opacity-25 transition-opacity group-hover:opacity-100"
          />
        </>
      )}

      <div
        data-anime-hero-picks
        className="relative z-10 flex flex-col gap-5 px-12 pb-12"
        data-saved={savedTick}
      >
        <div className="relative z-20 flex items-end justify-between gap-4">
          {showPicks && (
            <h2
              className="harbor-picks-heading text-[20px] font-medium tracking-tight text-ink"
              style={
                // Harbor sizes this heading like a row name, with the "Row titles" scale.
                harborRows
                  ? ({ "--row-title-scale": settings.rowTitleScale } as CSSProperties)
                  : undefined
              }
            >
              {picksTitle}
            </h2>
          )}
          <div data-harbor-over-art className="ms-auto flex flex-col items-end gap-2.5">
            <div data-harbor-reading-line className="flex min-h-[48px] items-center gap-3">
              <HeroMangaAdaptation meta={current} />
              <HeroSlideBadges meta={current} />
            </div>
            {slides.length > 1 && (
              <HeroPips total={slides.length} active={active} onSelect={setActive} />
            )}
          </div>
        </div>
        {!topPicks ? null : topPicks.length > 0 ? (
          <FeedShelf
            hero
            spotlight={spotlight}
            shelf={{ id: "topPicks", title: picksTitle }}
            items={topPicks}
            scrollKey="anime:topPicks"
          />
        ) : (
          showPicks && <PicksSkeleton />
        )}
      </div>
    </section>
  );
}

/** As high as the row that comes. */
function PicksSkeleton() {
  return (
    <div className="animate-pulse" aria-hidden>
      <Row>
        {Array.from({ length: 12 }, (_, i) => (
          <RowSkeletonCard key={i} shape="portrait" />
        ))}
      </Row>
    </div>
  );
}

export function AnimeHeroSkeleton({ picks = true }: { picks?: boolean }) {
  return (
    <section className="relative -mx-12 -mt-28" aria-hidden>
      <div className="absolute inset-0 z-0 overflow-hidden">
        <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-elevated/45 via-surface/30 to-canvas" />
        <div className="absolute inset-0 bg-gradient-to-r rtl:bg-gradient-to-l from-[var(--color-canvas)] from-0% via-[color-mix(in_oklch,var(--color-canvas),transparent_50%)] via-55% to-[color-mix(in_oklch,var(--color-canvas),transparent_92%)] to-100%" />
        <div
          className="absolute inset-x-0 bottom-0 h-[60%]"
          style={{
            background:
              "linear-gradient(to top, var(--color-canvas), color-mix(in oklch, var(--color-canvas), transparent 60%) 50%, transparent)",
          }}
        />
      </div>
      <div className="relative z-10 flex min-h-[520px] items-end px-12 pt-24 pb-10">
        <div className="flex max-w-[520px] flex-col gap-5">
          <div className="h-4 w-40 animate-pulse rounded-full bg-elevated/50" />
          <div className="h-16 w-[360px] max-w-full animate-pulse rounded-2xl bg-elevated/50" />
          <div className="h-4 w-56 animate-pulse rounded-full bg-elevated/40" />
          <div className="flex flex-col gap-2">
            <div className="h-3 w-[440px] max-w-full animate-pulse rounded-full bg-elevated/30" />
            <div className="h-3 w-[400px] max-w-full animate-pulse rounded-full bg-elevated/30" />
            <div className="h-3 w-[280px] max-w-full animate-pulse rounded-full bg-elevated/30" />
          </div>
          <div className="mt-1 flex items-center gap-3">
            <div className="h-12 w-44 animate-pulse rounded-md bg-elevated/55" />
            <div className="h-12 w-12 animate-pulse rounded-md bg-elevated/40" />
          </div>
        </div>
      </div>
      <div className="relative z-10 flex flex-col gap-5 px-12 pb-12">
        {/* The heading's line holds the badges and the dots too, so it is there without the picks. */}
        <div className="flex h-[74px] items-end">
          {picks && <div className="h-5 w-44 animate-pulse rounded-full bg-elevated/45" />}
        </div>
        {picks && <PicksSkeleton />}
      </div>
    </section>
  );
}

/** `height` is that of the last name or logo that stood here. */
function HeroLogo({
  title,
  logo,
  height,
}: {
  title: string;
  logo?: string;
  height: RefObject<number>;
}) {
  const [failed, setFailed] = useState(false);
  const nameRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (nameRef.current) height.current = nameRef.current.offsetHeight;
  });
  useEffect(() => {
    setFailed(false);
  }, [logo]);
  if (logo && !failed) {
    return (
      <HeroLogoImage logo={logo} title={title} height={height} onFail={() => setFailed(true)} />
    );
  }
  return (
    <h1
      ref={nameRef}
      className="font-display text-[56px] font-medium leading-[0.98] tracking-tight text-ink drop-shadow-[0_2px_22px_rgba(0,0,0,0.6)]"
    >
      {title}
    </h1>
  );
}

function CrunchyrollBadge({ name, year, id }: { name: string; year?: number; id?: string }) {
  const t = useT();
  const [hover, setHover] = useState(false);
  const win = findTopAward(name, year, id);
  const srcIcon = useAwardIcon(win?.source ?? "");
  if (!win) return null;
  const src = awardSourceMeta(win.source);
  const label = win.isAOTY
    ? `${win.year} ${t("Anime of the Year")}`
    : `${win.year} ${t(win.categoryName.replace(/^Best\s+/i, "Best "))}`;
  const iconUrl = srcIcon ?? src.iconSmall;
  const invert = !srcIcon && win.source === "animation_kobe" ? "brightness-0 invert" : "";
  const iconCls = `h-4 w-4 shrink-0 object-contain ${invert}`;
  const tipIconCls = `h-3.5 w-3.5 object-contain ${invert}`;
  return (
    <div
      className="relative inline-flex items-center gap-2 self-start"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <img src={iconUrl} alt="" width={16} height={16} className={iconCls} draggable={false} />
      <span className="text-[12.5px] font-semibold uppercase tracking-[0.14em] text-ink">
        {label}
      </span>
      <div
        role="tooltip"
        className={`pointer-events-none absolute start-0 top-full z-30 mt-2 w-max max-w-[280px] origin-top-left rtl:origin-top-right rounded-xl border border-edge-soft/70 bg-elevated/95 px-3.5 py-2.5 text-start shadow-[0_18px_40px_-16px_rgba(0,0,0,0.8)] backdrop-blur-md transition-all duration-150 ${
          hover ? "scale-100 opacity-100" : "scale-95 opacity-0"
        }`}
      >
        <div className="flex items-center gap-2">
          <img
            src={iconUrl}
            alt=""
            width={14}
            height={14}
            className={tipIconCls}
            draggable={false}
          />
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-accent">
            {src.name}
          </span>
        </div>
        <div className="mt-1 text-[13.5px] font-semibold text-ink">
          {win.year} {win.categoryName}
        </div>
        <div className="mt-0.5 text-[11.5px] text-ink-muted">
          {t("{year} ceremony · {title}", { year: win.year, title: win.title })}
        </div>
      </div>
    </div>
  );
}

function TrendingBadge({ source }: { source: string }) {
  const t = useT();
  return (
    <div className="inline-flex items-center gap-2 self-start">
      <TrendingUp size={16} strokeWidth={2.4} className="shrink-0 text-accent" />
      <span className="text-[12.5px] font-semibold uppercase tracking-[0.14em] text-ink">
        {t("Trending on {source}", { source })}
      </span>
    </div>
  );
}

function HeroTags({ meta }: { meta: Meta }) {
  const t = useT();
  const parts: string[] = [];
  if (meta.releaseInfo) parts.push(meta.releaseInfo);
  parts.push(t("Subtitled"));
  if (meta.genres && meta.genres.length > 0) {
    parts.push(
      meta.genres
        .slice(0, 3)
        .map((genre) => t(genre))
        .join(", "),
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-ink-muted">
      {parts.map((p, i) => (
        <span key={`${p}-${i}`} className="inline-flex items-center gap-2">
          {i > 0 && (
            <span aria-hidden className="text-ink-subtle">
              ·
            </span>
          )}
          <span>{p}</span>
        </span>
      ))}
    </div>
  );
}

function HeroLogoImage({
  logo,
  title,
  height,
  onFail,
}: {
  logo: string;
  title: string;
  height: RefObject<number>;
  onFail: () => void;
}) {
  const art = useArtFallback([logo]);
  const [shown, setShown] = useState(false);
  const [room] = useState(() => height.current);
  useEffect(() => {
    if (art.exhausted && !shown) onFail();
  }, [art.exhausted, shown, onFail]);
  // A better logo that does not come leaves the one that is shown.
  if (!art.src && !shown) return null;
  // Until the logo has loaded the text around it stays where it was, and the name stands in.
  return (
    <div className="relative flex w-full flex-col" style={{ height: shown ? undefined : room }}>
      {!shown && room > 0 && (
        <span
          aria-hidden
          className="absolute inset-x-0 -bottom-2 truncate pb-2 font-display font-medium leading-[0.98] tracking-tight text-ink [animation:harbor-fade-in_240ms_ease-out_200ms_both]"
          style={{ fontSize: Math.min(56, room) }}
        >
          {title}
        </span>
      )}
      <TitleLogo
        keep={title}
        src={art.src ?? logo}
        alt={title}
        decoding="async"
        onArrive={art.onLoad}
        onLoad={(img) => {
          height.current = img.offsetHeight;
          setShown(true);
        }}
        onError={art.onError}
        className="shrink-0 max-h-[120px] w-auto max-w-[420px] object-contain object-left rtl:object-right drop-shadow-[0_6px_24px_rgba(0,0,0,0.55)]"
        fade="420ms cubic-bezier(0.32, 0.72, 0.24, 1)"
      />
    </div>
  );
}
