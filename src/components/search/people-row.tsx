import { PacedImage } from "@/components/paced-image";
import { User, UserRound } from "lucide-react";
import { NavArrow } from "@/components/nav-arrow";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isRtl, useT, useUiLanguage } from "@/lib/i18n";
import { horizontalScrollState } from "@/lib/horizontal-scroll";
import type { SearchPerson } from "@/lib/search";
import { useView } from "@/lib/view";
import { useContextMenu } from "@/lib/context-menu";

const CARD_WIDTH = 104;
const GAP = 16;

export function PeopleRow({
  people,
  onClose,
  onOpenPerson,
}: {
  people: SearchPerson[];
  onClose: () => void;
  onOpenPerson?: (p: SearchPerson) => void;
}) {
  const { openPerson } = useView();
  const { open } = useContextMenu();
  const t = useT();
  const withPhotos = people.filter((p) => p.profile);
  const trackRef = useRef<HTMLDivElement>(null);
  const [scrollState, setScrollState] = useState({ canPrev: false, canNext: false });

  const recompute = useCallback(() => {
    const el = trackRef.current;
    if (!el) {
      setScrollState({ canPrev: false, canNext: false });
      return;
    }
    const { position, max } = horizontalScrollState(el);
    setScrollState({
      canPrev: position > 4,
      canNext: position < max - 4,
    });
  }, []);

  useLayoutEffect(() => {
    recompute();
  }, [withPhotos.length, recompute]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    track.addEventListener("scroll", recompute, { passive: true });
    const ro = new ResizeObserver(recompute);
    ro.observe(track);
    return () => {
      track.removeEventListener("scroll", recompute);
      ro.disconnect();
    };
  }, [recompute]);

  const page = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = CARD_WIDTH + GAP;
    const visible = Math.max(1, Math.floor(el.clientWidth / step));
    const sign = horizontalScrollState(el).rtl ? -dir : dir;
    el.scrollBy({ left: sign * step * visible, behavior: "smooth" });
  };

  if (withPhotos.length === 0) return null;

  return (
    <section>
      <SectionTitle>{t("People")}</SectionTitle>
      <div className="group/people relative">
        <div
          ref={trackRef}
          className="flex overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [scroll-snap-type:x_mandatory]"
          style={{ gap: `${GAP}px` }}
        >
          {withPhotos.map((p) => (
            <button
              key={p.id}
              onContextMenu={(event) =>
                open(event, {
                  kind: "actions",
                  id: `person:${p.id}`,
                  label: p.name,
                  image: p.profile
                    ? {
                        src: `https://image.tmdb.org/t/p/h632${p.profile}`,
                        publicUrl: `https://image.tmdb.org/t/p/h632${p.profile}`,
                        label: p.name,
                      }
                    : undefined,
                  actions: () => [
                    {
                      id: `person:open:${p.id}`,
                      icon: <UserRound size={16} />,
                      label: t("View details"),
                      run: () => {
                        if (onOpenPerson) onOpenPerson(p);
                        else {
                          openPerson(p.id);
                          onClose();
                        }
                      },
                    },
                  ],
                })
              }
              onClick={() => {
                if (onOpenPerson) {
                  onOpenPerson(p);
                  return;
                }
                openPerson(p.id);
                onClose();
              }}
              className="group flex shrink-0 flex-col items-center gap-2 text-center [scroll-snap-align:start]"
              style={{ width: `${CARD_WIDTH}px` }}
            >
              <div className="relative h-[84px] w-[84px] overflow-hidden rounded-full ring-1 ring-edge-soft transition-all duration-200 group-hover:ring-2 group-hover:ring-ink/40 group-active:scale-[0.97]">
                {p.profile ? (
                  <PacedImage
                    src={`https://image.tmdb.org/t/p/w185${p.profile}`}
                    alt=""
                    draggable={false}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.06]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-elevated text-ink-subtle">
                    <User size={36} strokeWidth={1.5} />
                  </div>
                )}
              </div>
              <div className="flex w-full flex-col px-1">
                <span className="truncate text-[13px] font-semibold text-ink">{p.name}</span>
                <span className="truncate text-[11.5px] text-ink-subtle">{p.knownFor}</span>
              </div>
            </button>
          ))}
        </div>
        <ArrowButton side="left" visible={scrollState.canPrev} onClick={() => page(-1)} />
        <ArrowButton side="right" visible={scrollState.canNext} onClick={() => page(1)} />
      </div>
    </section>
  );
}

function ArrowButton({
  side,
  visible,
  onClick,
}: {
  side: "left" | "right";
  visible: boolean;
  onClick: () => void;
}) {
  const t = useT();
  const rtl = isRtl(useUiLanguage());
  return (
    <NavArrow
      scrollsRow
      dir={side}
      onClick={onClick}
      label={t((side === "left") !== rtl ? "Scroll left" : "Scroll right")}
      size={26}
      className={`absolute top-[42px] z-10 h-10 w-10 -translate-y-1/2 ${
        side === "left" ? "start-1" : "end-1"
      } ${
        visible
          ? "opacity-0 group-hover/people:opacity-100 pointer-events-auto"
          : "pointer-events-none opacity-0"
      }`}
    />
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-3 text-[12px] font-semibold uppercase tracking-[0.2em] text-ink-subtle">
      {children}
    </h3>
  );
}
