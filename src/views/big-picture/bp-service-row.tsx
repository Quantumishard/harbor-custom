import { useRef, useCallback, useEffect, useState, type CSSProperties } from "react";
import type { SceneRow } from "../home/scene-model";
import { isTvBuild } from "@/lib/platform";
import { bpRingMoving, subscribeBpRingMotion } from "./bp-ring-motion";
import { ServiceLogo } from "@/components/service-logo";
import { SERVICES } from "@/lib/providers/streaming";
import { SFX } from "@/lib/sfx";
import type { StreamingService } from "@/lib/settings";
import { useBpT } from "./bp-i18n";
import { BpRowHeader, type BpRowLead } from "./bp-row-header";
import { useBpServicePosters } from "./use-bp-service-posters";
import { publishBpBandArt, type BpBandArt } from "./use-bp-sections";

const TRACK =
  "flex gap-[clamp(11px,1vw,20px)] overflow-x-auto px-[var(--bp-gutter)] pt-[clamp(22px,2.6vh,40px)] pb-[60px] -mb-[38px] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
const CARD_WIDTH = "clamp(150px, 12.4vw, 244px)";

const FILL =
  "bg-[color-mix(in_oklab,var(--svc)_var(--svc-a),var(--bp-panel))] data-[bp-focus=true]:bg-[color-mix(in_oklab,var(--svc)_var(--svc-a-on),var(--bp-panel))]";

const SHEEN =
  "linear-gradient(to bottom, color-mix(in oklab, var(--color-ink) 12%, transparent) 0%, transparent 46%, color-mix(in oklab, var(--bp-void) 55%, transparent) 100%)";

function rgbOf(hex: string): string {
  const raw = hex.replace("#", "");
  const full = raw.length === 3 ? raw.replace(/./g, (c) => c + c) : raw;
  const n = Number.parseInt(full, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

function tileStyle(s: StreamingService): CSSProperties {
  // apple and starz are the only white tints in SERVICES: at 62% their tile
  // paints white and the mark, which is force-inverted to white, disappears.
  const alpha = SERVICES[s].tint.toUpperCase() === "#FFFFFF" ? 18 : 62;
  return {
    width: CARD_WIDTH,
    aspectRatio: "1.2 / 1",
    "--svc": SERVICES[s].tint,
    "--svc-base": `rgba(${rgbOf(SERVICES[s].tint)} / ${alpha / 100})`,
    "--svc-a": `${alpha}%`,
    "--svc-a-on": `${alpha + 18}%`,
  } as CSSProperties;
}

function useServiceFocus() {
  const [focused, setFocused] = useState<StreamingService | null>(null);
  const posters = useBpServicePosters(focused);
  const wanted = useRef<StreamingService | null>(null);
  const settledOnly = isTvBuild();
  useEffect(() => {
    if (!settledOnly) return;
    return subscribeBpRingMotion(() => {
      if (!bpRingMoving() && wanted.current) setFocused(wanted.current);
    });
  }, [settledOnly]);

  const recordFor = useCallback(
    (s: StreamingService): BpBandArt => ({
      key: `service:${s}`,
      tint: rgbOf(SERVICES[s].tint),
      posters: s === focused ? posters : undefined,
      logo: SERVICES[s].logo,
      // Several services ship no mark. The name is unused while the logo paints
      // and becomes the subject when it does not, so the band still says which
      // service you are on instead of falling back to the generic band title.
      title: SERVICES[s].name,
      logoScale: "subject",
    }),
    [focused, posters],
  );

  // The poster field resolves long after the focus that asked for it, so the
  // band has to be republished when it lands. Moving this into onFocus alone
  // leaves the mosaic permanently empty.
  useEffect(() => {
    if (focused && wanted.current === focused) publishBpBandArt("services", recordFor(focused));
  }, [focused, recordFor]);

  return useCallback(
    (s: StreamingService) => {
      wanted.current = s;
      // Publish the lightweight brand immediately so the shared band timers
      // restart. Fetch only the final service and keep the rail out of React
      // reconciliation while keys are repeating.
      if (settledOnly) {
        publishBpBandArt("services", recordFor(s));
        if (bpRingMoving()) return;
      }
      setFocused(s);
    },
    [recordFor, settledOnly],
  );
}

function serviceFace(
  s: StreamingService,
  onOpen?: (s: StreamingService) => void,
  mark?: React.ReactNode,
) {
  return (
    <button
      key={s}
      type="button"
      data-bp-focusable
      data-bp-tile
      data-bp-service={s}
      data-bp-restore-key={`service:${s}`}
      onClick={() => {
        SFX.click();
        onOpen?.(s);
      }}
      aria-label={SERVICES[s].name}
      className={`group relative flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--bp-r-md)] border border-[var(--bp-edge)] transition-[background-color] duration-[var(--bp-dur-fast)] ease-[var(--bp-ease)] ${FILL}`}
      style={tileStyle(s)}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: SHEEN }}
      />
      <span className="relative flex h-[40%] w-[72%] items-center justify-center text-center text-ink [&>img]:max-h-full [&>img]:max-w-full [&>img]:object-contain">
        {mark ?? <ServiceLogo service={s} height={80} onBrand />}
      </span>
    </button>
  );
}

export function useServiceShelf(
  services: StreamingService[],
  title: string,
  onOpen: (s: StreamingService) => void,
): SceneRow | undefined {
  const setFocused = useServiceFocus();
  if (!services.length) return;
  return {
    key: "services",
    title,
    wide: true,
    ranked: false,
    trackClass: TRACK,
    items: services.map((s) => ({
      meta: {
        id: "service:" + s,
        type: "other",
        name: SERVICES[s].name,
        background: SERVICES[s].logo,
      },
      activate: () => {
        SFX.click();
        onOpen(s);
      },
      focus: () => setFocused(s),
      template: (_, loaded) =>
        serviceFace(
          s,
          undefined,
          loaded ? (
            <img
              alt=""
              className="h-full w-full object-contain"
              style={{ filter: "var(--service-logo-filter, brightness(0) invert(1))" }}
            />
          ) : (
            <span className="w-full text-[14.5px] font-semibold tracking-tight">
              {SERVICES[s].name}
            </span>
          ),
        ),
    })),
  };
}

export function BpServiceRow({
  services,
  onOpen,
  lead,
}: {
  services: StreamingService[];
  onOpen: (s: StreamingService) => void;
  lead?: BpRowLead;
}) {
  const t = useBpT();
  const setFocused = useServiceFocus();
  if (services.length === 0) return null;

  const title = lead?.title ?? t("Your Streaming");

  return (
    <section
      data-bp-row
      data-bp-row-key="services"
      data-bp-row-tab={lead?.tab}
      aria-label={lead ? title : undefined}
      className="relative"
    >
      <BpRowHeader title={title} lead={lead} />
      <div
        data-bp-scroll-x
        onFocus={(e) => {
          const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-bp-service]");
          setFocused((cell?.dataset.bpService as StreamingService | undefined) ?? services[0]);
        }}
        className={TRACK}
      >
        {services.map((s) => serviceFace(s, onOpen))}
      </div>
    </section>
  );
}
