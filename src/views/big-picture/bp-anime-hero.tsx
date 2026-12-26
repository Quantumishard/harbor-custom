import { useEffect, useMemo, useState } from "react";
import { useHeroLogos } from "@/components/anime-hero/use-hero-logos";
import { TitleLogo } from "@/components/title-logo";
import type { Meta } from "@/lib/cinemeta";
import { isTvBuild } from "@/lib/platform";
import { useProxiedImageSrc } from "@/lib/remote-image-proxy";
import { useSettings } from "@/lib/settings";
import type { LibraryItem } from "@/lib/stremio";
import { useTitleLogo } from "@/lib/title-logo";
import { BP_COPY_IN, BP_COPY_OUT, BP_META_SETTLE_MS, useBpCopyGate } from "./bp-backdrop-commit";
import { BpAnimeHeroActions } from "./bp-anime-hero-actions";
import { BpAnimeHeroAvailability, BpAnimeHeroMeta } from "./bp-anime-hero-meta";
import type { BpPagePhase } from "./bp-catalog-page";
import { cwMeta } from "./bp-cw-row";
import {
  readBpCwItem,
  seedBpMeta,
  unlockBpMeta,
  unpinBpMeta,
  useBpFocusedMeta,
} from "./bp-focus-meta";

const HERO_H: Record<BpPagePhase, string> = {
  nav: "h-[clamp(374px,58.3vh,630px)]",
  hero: "h-[clamp(374px,58.3vh,630px)]",
  row: "h-[clamp(374px,58.3vh,630px)]",
};

const COPY_W = "max-w-[min(36vw,410px)]";

const LOGO_BOX = "max-h-[clamp(88px,13.7vh,160px)] max-w-[min(28vw,320px)]";

function BpHeroMark({ meta }: { meta: Meta | null }) {
  const src = useProxiedImageSrc(meta?.providerBadge?.logo);
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      decoding="async"
      data-bp-hero-mark
      className="mb-[18px] block h-[clamp(19px,3.2vh,29px)] w-auto object-contain opacity-[0.85]"
    />
  );
}

/** `id` is the title the logo belongs to, which changes a moment before the name does. */
function BpHeroLogo({ id, title, logo }: { id?: string; title: string; logo?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [logo]);

  if (!logo || failed) {
    if (!title) return null;
    return (
      <h1
        data-bp-hero-title
        className="line-clamp-2 max-w-[min(50vw,720px)] font-display text-[clamp(30px,4.7vh,44px)] font-semibold leading-[1.15] tracking-[-0.02em] text-ink [overflow-wrap:anywhere]"
      >
        {title}
      </h1>
    );
  }
  return (
    <TitleLogo
      keep={id}
      src={logo}
      alt={title}
      decoding="async"
      onError={() => setFailed(true)}
      fade="var(--bp-dur-slow) var(--bp-ease)"
      data-bp-anime-logo
      className={`block w-auto object-contain object-left drop-shadow-[0_5px_22px_color-mix(in_oklab,var(--bp-void)_72%,transparent)] motion-reduce:transition-none! rtl:object-right ${LOGO_BOX}`}
    />
  );
}

export function BpAnimeHero({
  phase,
  heroSlide,
  slides,
  cwItems,
  topPicks,
  onSelect,
}: {
  phase: BpPagePhase;
  heroSlide?: Meta | null;
  slides: Meta[];
  cwItems: LibraryItem[];
  topPicks: Meta[];
  onSelect: (m: Meta) => void;
}) {
  const { settings } = useSettings();

  const leadCw = useMemo(() => cwItems.find((i) => i.background) ?? cwItems[0] ?? null, [cwItems]);
  const lead = useMemo(
    () => heroSlide ?? (leadCw ? cwMeta(leadCw) : (slides[0] ?? topPicks[0] ?? null)),
    [heroSlide, leadCw, slides, topPicks],
  );

  // TV poster navigation already knows when a burst of presses ends.
  // Use that signal for copy and artwork together. The hero buttons still
  // follow their own focus immediately.
  const subject = useBpFocusedMeta(isTvBuild() && phase === "row" ? BP_META_SETTLE_MS : 0) ?? lead;

  // Avoid a Kitsu/TVDB/TMDB logo lookup for every title crossed.
  const settled = useBpFocusedMeta(200) ?? lead;
  const near = useMemo(() => (settled ? [settled] : []), [settled]);
  const logos = useHeroLogos(near, settings);
  const pinnedLogo = useTitleLogo(subject?.id);
  const logo = useProxiedImageSrc(
    pinnedLogo ?? (subject ? (logos[subject.id] ?? subject.logo) : undefined),
  );
  const { shown: hero, on } = useBpCopyGate(subject, `card:${subject?.id ?? ""}`);

  useEffect(() => {
    unpinBpMeta();
    seedBpMeta(lead ?? null);
  }, [lead?.id]);

  useEffect(() => unlockBpMeta, []);

  const busCw = readBpCwItem();
  const resume =
    leadCw && subject?.id === leadCw._id
      ? leadCw
      : busCw && busCw._id === subject?.id
        ? busCw
        : null;

  const fade = on ? BP_COPY_IN : BP_COPY_OUT;

  // BpAmbient paints the only backdrop here, so this reserves height and nothing
  // else. A filled box would draw a hard edge across the ambient.
  return (
    <section
      data-bp-anime-hero
      aria-label={subject?.name}
      className={`relative z-20 shrink-0 transition-[height] duration-[var(--bp-dur-slow)] ease-[var(--bp-ease)] motion-reduce:transition-none [animation:bp-hero-land_var(--bp-dur-slow)_var(--bp-ease)_backwards] motion-reduce:[animation:none] ${HERO_H[phase]}`}
    >
      {/* Vertical stack, bottom anchored in the tall HERO_H box. The box is back
          to its own 58.3vh now that data-bp-hero-box is off it, not the 42vh the
          shared spotlight rule imposed: at 42vh the logo, facts, description, two
          buttons and the availability line overflowed upward past the box top and
          the logo hid behind the nav. At 58.3vh the same stack clears the nav at
          every size and the copy uses the width the anime hero has to spend. */}
      <div className="flex h-full flex-col justify-end px-[var(--bp-gutter)] pb-[clamp(13px,3.8vh-14px,38px)]">
        <div data-bp-xfade className={fade}>
          <BpHeroMark meta={hero ?? subject} />
          {/* As tall as a logo from the start, so a title that turns into one moves nothing. */}
          <div className="flex min-h-[clamp(88px,13.7vh,160px)] items-end">
            <BpHeroLogo id={subject?.id} title={hero?.name ?? subject?.name ?? ""} logo={logo} />
          </div>
          <BpAnimeHeroMeta hero={hero} resume={resume} />
          {hero?.description && (
            <p
              data-bp-hero-desc-anime
              className={`mt-[clamp(14px,1.8vh,22px)] line-clamp-2 text-[clamp(15px,1.7vh,26px)] leading-[1.55] text-ink-muted ${COPY_W}`}
            >
              {hero.description}
            </p>
          )}
        </div>

        <BpAnimeHeroActions
          phase={phase}
          subject={subject}
          lead={lead}
          resume={Boolean(resume)}
          onSelect={onSelect}
        />

        <BpAnimeHeroAvailability hero={hero} fade={fade} />
      </div>
    </section>
  );
}
