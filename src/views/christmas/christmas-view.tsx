import { useCallback, useEffect, useRef, useState } from "react";
import { BackToTop } from "@/components/back-to-top";
import { ScrollRootContext } from "@/components/row";
import { useLocalDay } from "@/hooks/use-local-day";
import { CHRISTMAS_ROWS } from "@/lib/christmas";
import { FESTIVAL, festivalFilms } from "@/lib/christmas-festival";
import { useInstallFeatures, useInstallFeaturesReady } from "@/lib/features/install";
import { useT } from "@/lib/i18n";
import { useSectionBack } from "@/lib/section-back";
import { useScrollMemory, useView } from "@/lib/view";
import { SpooktoberMusicProvider } from "@/views/spooktober/spooktober-playlist";
import { ChristmasAdvent } from "./christmas-advent";
import { ChristmasPageSnow } from "./christmas-art";
import { ChristmasFrostHero } from "./christmas-frost-hero";
import { ChristmasMusic, ChristmasPlaylistPage } from "./christmas-music";
import {
  FestivalLaunch,
  NightPlanner,
  FestivalCreators,
  FestivalCollections,
  FestivalStars,
  FestivalPostcards,
  FestivalCarol,
  FestivalShelf,
  FestivalSpecials,
  FestivalAfterDark,
  FestivalReading,
} from "./christmas-festival";
import "./christmas-view.css";

type ChristmasViewProps = { active: boolean; onBack: () => void; entryToken?: number };

export function ChristmasView(props: ChristmasViewProps) {
  const features = useInstallFeatures();
  const music = useInstallFeaturesReady() && features.music;
  // The playlists play through the same source, playlist and connection flows as the Music view.
  return music ? (
    <SpooktoberMusicProvider active={props.active}>
      <ChristmasContent {...props} music />
    </SpooktoberMusicProvider>
  ) : (
    <ChristmasContent {...props} music={false} />
  );
}

function ChristmasContent({
  active,
  onBack,
  music,
  entryToken,
}: ChristmasViewProps & { music: boolean }) {
  const t = useT();
  const { openMeta } = useView();
  const today = useLocalDay(active);
  const scrollRef = useRef<HTMLElement>(null);
  const [playlist, setPlaylist] = useState<string | null>(null);
  const closePlaylist = useCallback(() => {
    setPlaylist(null);
    requestAnimationFrame(() =>
      scrollRef.current
        ?.querySelector<HTMLElement>(`[data-christmas-mix="${playlist}"]`)
        ?.focus({ preventScroll: true }),
    );
  }, [playlist]);
  const leave = useCallback(() => {
    // A visit from Home starts at the top, where today's door is; a title's page returns here.
    scrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
    onBack();
  }, [onBack]);
  useSectionBack(leave, active && !playlist);
  useScrollMemory("christmas", scrollRef, active);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (active && scroller && !scroller.contains(document.activeElement))
      scroller.focus({ preventScroll: true });
  }, [active]);

  return (
    <>
      <main
        ref={scrollRef}
        className="christmas-view harbor-scroll"
        tabIndex={-1}
        aria-label={t("christmas.title")}
        // Covered, not unmounted, while a playlist is open: the page keeps its scroll position.
        data-covered={playlist ? "" : undefined}
        inert={!!playlist}
      >
        <ScrollRootContext.Provider value={scrollRef}>
          {active && !playlist && <ChristmasPageSnow />}
          <ChristmasFrostHero date={today} onOpen={openMeta}>
            <FestivalLaunch music={music} />
          </ChristmasFrostHero>
          <div className="christmas-rows xf-rows">
            <ChristmasAdvent date={today} onOpen={openMeta} entryToken={entryToken} />
            <NightPlanner onOpen={openMeta} />
            <FestivalShelf
              id="xf-classics"
              title={t("christmas.row.classics")}
              items={CHRISTMAS_ROWS.find((r) => r.id === "classics")!.metas}
              onOpen={openMeta}
              tree
            />
            <FestivalCreators active={active && !playlist} onOpen={openMeta} />
            <FestivalCollections onOpen={openMeta} />
            <FestivalStars onOpen={openMeta} />
            <FestivalPostcards onOpen={openMeta} />
            <FestivalCarol onOpen={openMeta} />
            <FestivalShelf
              title={t("christmas.row.family")}
              items={CHRISTMAS_ROWS.find((r) => r.id === "family")!.metas}
              onOpen={openMeta}
              tree
            />
            <FestivalShelf
              id="xf-shows"
              title={t("christmas.festival.shows")}
              items={festivalFilms(FESTIVAL.shows)}
              onOpen={openMeta}
              icon="shows"
            />
            <FestivalAfterDark onOpen={openMeta} />
            <FestivalSpecials onOpen={openMeta} />
            <FestivalReading />
            {music && (
              <div id="xf-music">
                <ChristmasMusic onOpen={setPlaylist} />
              </div>
            )}
          </div>
          <BackToTop scrollRef={scrollRef} />
        </ScrollRootContext.Provider>
      </main>
      {music && playlist && (
        <ChristmasPlaylistPage playlistId={playlist} active={active} onBack={closePlaylist} />
      )}
    </>
  );
}
