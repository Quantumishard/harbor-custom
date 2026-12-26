import { sceneHomeEnabled, supportsSceneTheme } from "../home/scene-home";
import { useBpCuratedRow } from "./use-bp-collection-feed";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AwardSourceId } from "@/lib/anime-awards";
import type { Meta } from "@/lib/cinemeta";
import { isTvBuild } from "@/lib/platform";
import type { AwardType } from "@/lib/providers/wikidata";
import { useSettings } from "@/lib/settings";
import { BpAnimeAward } from "./bp-anime-awards";
import { BpAward } from "./bp-award";
import { BpAwardsBand, useAwardShelf } from "./bp-award-tiles";
import { pushBpBack } from "./bp-back";
import { BpCollectionsBand, collectionShelf } from "./bp-collections-band";
import { BpDiscoverWash } from "./bp-discover-wash";
import { BpGenreGrid } from "./bp-genre-grid";
import { useBpGenreGrid } from "./use-bp-genre-grid";
import { BpGenresBand, useGenreShelf } from "./bp-genre-tiles";
import { useBpT } from "./bp-i18n";
import { BpPeopleBand, peopleShelf } from "./bp-people-band";
import { BpRail, type BpRailEntry } from "./bp-rail";
import { readBpPosition } from "./bp-restore";
import { useBpEntryState } from "./bp-view-state";
import { BpRow } from "./bp-row";
import type { BpRowLead } from "./bp-row-header";
import { BpSceneCatalog } from "./bp-scene-catalog";
import { BpQueue } from "./queue/bp-queue";
import { BpQueueBand, useQueueShelf } from "./queue/bp-queue-band";
import { useBpRail } from "./use-bp-rail";
import { bpRailSignature, useBpLayoutReflow } from "./use-bp-row-layout";
import { landBpFocusIn, setBpFocus } from "./use-bp-focus";
import {
  BP_GENRES,
  useBpAwardsOverview,
  useBpDiscoverRails,
  useBpTopPeople,
} from "./use-bp-discover";

type BpDiscoverOverlay =
  | { kind: "queue" }
  | { kind: "award"; awardType: AwardType }
  | { kind: "anime-award"; source: AwardSourceId }
  | { kind: "genre"; genre: string };

const RAIL_COUNT = 8;
const PEOPLE_COUNT = 24;
const NO_RANKS = new Set<string>();

// The band's copy travels WITH its row, in one array, and the rail index is that
// entry's position in it. This replaced two separate expressions of the same
// order, a run of ROW_* constants plus arithmetic over the conditional bands,
// and a parallel `bands` array the page hero read by index to title itself.
// Either could drift off the other by hand: a duplicated index makes a row
// unreachable, a gap dead-ends vertical navigation outright, and a desynced
// title made the headline name a band that was not on screen.
type BpDiscoverEntry = BpRailEntry & { eyebrow: string; title: string; blurb: string };

export function BpDiscover({ onSelect }: { onSelect: (m: Meta) => void }) {
  const t = useBpT();
  const { settings } = useSettings();
  const [panel, setPanel] = useBpEntryState<{ overlay: BpDiscoverOverlay; opener: string } | null>(
    "discoverPanel",
    null,
  );
  const overlay = panel?.overlay;
  const [sceneShelf, setSceneShelf] = useState<string | null>(null);
  // Keyed by the band that supplied it: a colour picked up in Genres must not
  // follow the ring down into Collections, where nothing can ever replace it.
  const [tint, setTint] = useState<{ band: string; colour: string } | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<string | null>(panel?.opener ?? null);
  const savedRow = useRef(readBpPosition("discover")?.rowKey);

  const people = useBpTopPeople(PEOPLE_COUNT);
  const rails = useBpDiscoverRails(RAIL_COUNT);
  const awards = useBpAwardsOverview();
  const showCollections = Boolean(settings.tmdbKey);
  const showPeople = people.length > 0;
  const translated = sceneHomeEnabled() && supportsSceneTheme(settings);
  const curated = useBpCuratedRow(30, translated && showCollections && !overlay);
  const open = useCallback(
    (next: BpDiscoverOverlay, restoreKey: string) => {
      openerRef.current = restoreKey;
      setPanel({ overlay: next, opener: restoreKey });
    },
    [setPanel],
  );

  const openGenre = useCallback(
    (genre: string, surprise: boolean) =>
      open({ kind: "genre", genre }, surprise ? "bp-lead:genres" : "bp-genre:" + genre),
    [open],
  );
  const tintGenre = useCallback(
    (colour: string) =>
      setTint((old) =>
        old?.band === "genres" && old.colour === colour ? old : { band: "genres", colour },
      ),
    [],
  );
  const awardActions = useMemo(
    () => ({
      award: (type: AwardType) => open({ kind: "award", awardType: type }, "bp-award:" + type),
      anime: (source: AwardSourceId) =>
        open({ kind: "anime-award", source }, "bp-anime-award:" + source),
      all: () => open({ kind: "award", awardType: "oscar" }, "bp-lead:awards"),
      tint: (colour: string) =>
        setTint((old) =>
          old?.band === "awards" && old.colour === colour ? old : { band: "awards", colour },
        ),
    }),
    [open],
  );
  const openQueue = useCallback(() => open({ kind: "queue" }, "bp-lead:queue"), [open]);
  const tintQueue = useCallback(
    (colour: string) =>
      setTint((old) =>
        old?.band === "queue" && old.colour === colour ? old : { band: "queue", colour },
      ),
    [],
  );
  const queueTrack = useQueueShelf(translated, openQueue, tintQueue);
  const awardTrack = useAwardShelf(translated, awardActions);
  const genreTrack = useGenreShelf(translated, settings.tmdbKey, openGenre, tintGenre);
  const tracks = useMemo(() => {
    if (!translated) return [];
    const result = [];
    if (queueTrack) result.push(queueTrack);
    if (awardTrack) result.push(awardTrack);
    if (genreTrack) result.push(genreTrack);
    if (showCollections && curated.entries.length) result.push(collectionShelf(curated.entries, t));
    if (people.length) result.push(peopleShelf(people, t));
    return result;
  }, [translated, queueTrack, awardTrack, genreTrack, showCollections, curated.entries, people, t]);

  // Not a second expression of the order: an identity for "the rail changed",
  // which is what the warmer and the reflow rebind on.
  const signature = bpRailSignature([
    overlay ? "overlay" : "",
    showCollections ? "collections" : "",
    showPeople ? "people" : "",
    ...tracks.map((track) => track.key),
    ...rails.map((r) => r.key),
  ]);
  const { railRef, activeRow, railShift } = useBpRail(signature);
  // useBpDiscoverRails refreshes on its own, and a refresh can destroy the cell
  // holding the ring. Without this nothing carries data-bp-focus afterwards and
  // the next press teleports to the autofocus seed at row zero.
  useBpLayoutReflow({ railRef, signature, routeKey: "discover" });

  useEffect(() => {
    if (!overlay) return;
    return pushBpBack(() => {
      setPanel(null);
      return true;
    });
  }, [overlay, setPanel]);

  // The overlay replaces the rail, so nothing carries focus into it and the tile
  // that opened it is gone by the time it closes.
  //
  // A genre grid fills from TMDB, so the overlay first mounts holding a skeleton
  // with nothing focusable in it.
  useEffect(() => {
    if (overlay) return landBpFocusIn(() => overlayRef.current);
    const key = openerRef.current;
    openerRef.current = null;
    if (!key) return;
    const frame = window.requestAnimationFrame(() => {
      const back = document.querySelector<HTMLElement>(
        `[data-bp-restore-key="${CSS.escape(key)}"]`,
      );
      const surface =
        !back && translated
          ? document.querySelector<HTMLElement>('[data-scene-scope="discover"]')
          : null;
      if (back || surface) setBpFocus(back ?? surface, { silent: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [overlay, translated]);

  // Indices come from position in this list, never from arithmetic, and every
  // band's headline copy sits beside the node it describes.
  const leading = useMemo(() => {
    const entries: BpDiscoverEntry[] = [];

    entries.push({
      key: "queue",
      eyebrow: t("Discover"),
      title: t("Discovery Queue"),
      blurb: t("One pick at a time, full screen, until something lands."),
      node: <BpQueueBand onOpen={openQueue} onTint={tintQueue} />,
    });

    // Pushed unconditionally: BpAwardsBand renders nothing until its summaries
    // resolve, and BpRailRow's empty:hidden collapses the wrapper so the rail
    // shows no hole and the indices below keep their numbers.
    entries.push({
      key: "awards",
      eyebrow: t("Discover"),
      title: t("Awards"),
      blurb:
        awards.wins > 0 && awards.span
          ? t("{bodies} awards, {wins} winners, {span}, all offline", {
              bodies: awards.bodies,
              wins: awards.wins.toLocaleString(),
              span: awards.span,
            })
          : t("Every winner Harbor ships, browsable offline by year and category."),
      node: (
        <BpAwardsBand
          onTint={awardActions.tint}
          onOpenAward={awardActions.award}
          onOpenAnime={awardActions.anime}
          onOpenAll={awardActions.all}
        />
      ),
    });

    return entries;
  }, [t, awards, openQueue, tintQueue, awardActions]);

  const genreActive = activeRow === leading.length;
  const prepare = isTvBuild() && rails.length > 0;
  const genres = useMemo<BpDiscoverEntry>(
    () => ({
      key: "genres",
      eyebrow: t("Discover"),
      title: t("Genres"),
      blurb: t("{n} shelves, one press into any of them", { n: BP_GENRES.length }),
      node: (
        <BpGenresBand
          active={genreActive}
          prepare={prepare}
          onTint={(colour) => setTint({ band: "genres", colour })}
          onOpen={(genre) => open({ kind: "genre", genre }, `bp-genre:${genre}`)}
          onSurprise={() => {
            const pick = BP_GENRES[Math.floor(Math.random() * BP_GENRES.length)];
            open({ kind: "genre", genre: pick }, "bp-lead:genres");
          }}
        />
      ),
    }),
    [genreActive, prepare, open, t],
  );

  const { shelves, leads } = useMemo(() => {
    const entries: BpDiscoverEntry[] = [];
    const links = new Map<string, BpRowLead>();
    entries.push({
      key: "collections",
      eyebrow: t("Discover"),
      title: t("Collections"),
      blurb: t("Sagas and series, gathered in the order they were meant to be watched."),
      node: showCollections ? <BpCollectionsBand /> : null,
    });

    entries.push({
      key: "people",
      eyebrow: t("Discover"),
      title: t("Top People"),
      blurb: t("Top {n}, ranked by the work they left behind", { n: people.length }),
      node: showPeople ? <BpPeopleBand people={people} /> : null,
    });

    for (const rail of rails) {
      const series = rail.metas[0]?.type === "series";
      const shelf = rail.kicker ? t(rail.kicker) : t(rail.name);
      const lead: BpRowLead = {
        rowKey: rail.key,
        title: shelf,
        action: series ? t("All shows") : t("All movies"),
        tab: series ? "shows" : "movies",
      };
      links.set(rail.key, lead);
      entries.push({
        key: rail.key,
        catalogCards: true,
        eyebrow: t("Picked for you"),
        title: t(rail.name),
        blurb: t("{n} picks, refreshed daily", { n: rail.metas.length }),
        node: <BpRow title={shelf} metas={rail.metas} onSelect={onSelect} lead={lead} />,
      });
    }

    return { shelves: entries, leads: links };
  }, [t, showCollections, showPeople, people, rails, onSelect]);

  if (overlay) {
    return (
      <div ref={overlayRef} data-bp-dialog className="absolute inset-0 bg-[var(--bp-void)]">
        {overlay.kind === "queue" && <BpQueue onSelect={onSelect} />}
        {overlay.kind === "award" && <BpAward awardType={overlay.awardType} onSelect={onSelect} />}
        {overlay.kind === "anime-award" && (
          <BpAnimeAward sourceId={overlay.source} onSelect={onSelect} />
        )}
        {overlay.kind === "genre" && <BpGenreOverlay panel={overlay} onSelect={onSelect} />}
      </div>
    );
  }

  // Focus changes update the heading without recreating every poster and medal.
  const entries = [...leading, genres, ...shelves];
  const start = queueTrack
    ? 0
    : tracks.length
      ? leading.length + (genreTrack ? 0 : 1) - (awardTrack ? 1 : 0)
      : entries.length - rails.length;
  const selected =
    activeRow === start && sceneShelf ? entries.find((entry) => entry.key === sceneShelf) : null;
  const band = selected ?? entries[Math.min(activeRow, entries.length - 1)] ?? entries[0];
  // The queue, awards and genres fill the first viewport. Let the shared rail
  // prepare the following bands individually, including a deep return target.
  const savedKey = savedRow.current === "collections-band" ? "collections" : savedRow.current;
  const restoreIndex = isTvBuild()
    ? entries.findIndex((entry) => entry.key === savedKey)
    : undefined;
  const renderRail = (surface?: React.ReactNode) => (
    <BpRail
      railRef={railRef}
      entries={
        surface
          ? [
              ...entries.slice(0, start),
              { key: "discover-posters", node: surface, catalogCards: true },
            ]
          : entries
      }
      activeRow={activeRow}
      railShift={railShift}
      restoreIndex={
        surface && restoreIndex !== undefined ? Math.min(start, restoreIndex) : restoreIndex
      }
      lookahead={4}
    />
  );

  return (
    <div className="relative flex h-full flex-col">
      <BpDiscoverWash
        tint={tint && tint.band === band?.key ? tint.colour : null}
        bandId={band?.key ?? "awards"}
      />
      <div className="relative z-20 shrink-0 px-[var(--bp-gutter)] pb-[clamp(10px,1.6vh,24px)] pt-[var(--bp-page-top)]">
        <div
          key={band?.key}
          className="flex flex-col gap-[clamp(3px,0.5vh,8px)] [animation:bp-rise_var(--bp-dur)_var(--bp-ease)_backwards] motion-reduce:[animation:none]"
        >
          <span className="text-[clamp(9.5px,1.5vh,17px)] font-bold uppercase tracking-[0.2em] text-ink-subtle">
            {band?.eyebrow ?? t("Discover")}
          </span>
          <h1 className="font-display text-[clamp(24px,4.2vh,58px)] font-semibold leading-[1.03] tracking-[-0.02em] text-ink">
            {band?.title}
          </h1>
          <p className="line-clamp-2 max-w-[min(52vw,860px)] text-[clamp(12.5px,1.75vh,21px)] text-ink-muted">
            {band?.blurb}
          </p>
        </div>
      </div>
      <BpSceneCatalog
        embedded={{
          scope: "discover",
          primary: !!queueTrack,
          onShelfChange: setSceneShelf,
          wrap: renderRail,
        }}
        tracks={tracks}
        rows={rails}
        leads={leads}
        ranks={NO_RANKS}
        onSelect={onSelect}
      >
        {renderRail()}
      </BpSceneCatalog>
    </div>
  );
}

function BpGenreOverlay({
  panel,
  onSelect,
}: {
  panel: Extract<BpDiscoverOverlay, { kind: "genre" }>;
  onSelect: (m: Meta) => void;
}) {
  const { genre } = panel;
  const feed = useBpGenreGrid(genre, panel);
  return (
    <BpGenreGrid
      genre={genre}
      metas={feed.metas}
      status={feed.status}
      onMore={feed.more}
      onRetry={feed.retry}
      onSelect={onSelect}
    />
  );
}
