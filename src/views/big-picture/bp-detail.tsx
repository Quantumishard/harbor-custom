import type { RemotePlayback } from "@/lib/remote/protocol";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Meta } from "@/lib/cinemeta";
import { type PlayEpisode } from "@/lib/view";
import { useHeroLogos } from "@/components/anime-hero/use-hero-logos";
import { useHideAnimeMetas } from "@/lib/anime-hide";
import { useInLocalLibrary } from "@/lib/local-library";
import { useTitleMediaServers } from "@/hooks/use-title-media-servers";
import { useSettings } from "@/lib/settings";
import { ratingTarget } from "@/lib/ratings/types";
import type { AwardType } from "@/lib/providers/wikidata";
import { useBpDetail, type BpDetailData } from "./use-bp-detail";
import { bpEpisodeAt, useBpEpisodeIds } from "./bp-episode-ids";
import { isAnimeId } from "@/views/mobile/mobile-detail/anime-data";
import { bpAnimePlayEpisode, useBpAnimeDetail, type BpAnimeDetail } from "./use-bp-anime-detail";
import { useBpLibraryItem } from "./use-bp-library-item";
import { BpAnimeSeasonChips, BpAnimeEpisodeStrip } from "./bp-anime-seasons";
import { BpAnimeCharactersRow } from "./bp-anime-characters";
import { BpEpisodeSeasonChips, BpEpisodeStrip, useBpEpisodeStrip } from "./bp-episodes";
import { BpAnimeCastRow, BpCastRow, useCastShelf } from "./bp-cast-row";
import { BpGalleryRows, type Gallery } from "./bp-gallery-row";
import { BpFacts } from "./bp-facts";
import { BpRow } from "./bp-row";
import { sceneHomeEnabled } from "../home/scene-home";
import { BpRelatedShelves } from "./bp-scene-catalog";
import { BpProgressiveList } from "./bp-progressive-list";
import { BpTrailer } from "./bp-trailer";
import { resolveTrailerCandidates } from "@/lib/trailer-resolver";
import { BpStreams } from "./bp-streams";
import {
  bpPlayPending,
  bpPlayResumeAt,
  bpPlayVersion,
  subscribeBpPlay,
  takeBpPlayIntent,
} from "./bp-play-request";
import { BpPageMessage } from "./bp-page-message";
import { runBpBack } from "./bp-back";
import { BpRateDialog } from "./bp-rate-dialog";
import { BpListDialog } from "./bp-list-dialog";
import { BpSeasonMenu } from "./bp-season-menu";
import { BpStatusDialog } from "./bp-status-dialog";
import { useBpDetailActions } from "./use-bp-detail-actions";
import { useBpTrackers } from "./use-bp-trackers";
import { lockBpMeta, unlockBpMeta } from "./bp-focus-meta";
import { useBpT } from "./bp-i18n";
import { BpAwardsRow, useBpTitleAwards } from "./detail/bp-awards-row";
import { BpAwardDetailDialog } from "./detail/bp-award-detail-dialog";
import { BpCrewRow } from "./detail/bp-crew-row";
import { BpDetailHero } from "./detail/bp-detail-hero";
import { BpFactsDialog } from "./detail/bp-facts-dialog";
import { bpResumeMark, savedAnimeEpisode } from "./detail/bp-resume-mark";
import { useBpGroundFade } from "./detail/use-bp-ground-fade";
import { BpVideosRow } from "./detail/bp-videos-row";
import { BpWatchOnRow } from "./detail/bp-watch-on-row";
import { useMoreLikeThis } from "@/lib/use-more-like-this";

type DetailProps = {
  metaId: string;
  pageActive: boolean;
  onSelect: (m: Meta) => void;
  onSources: (
    meta: Meta,
    episode: PlayEpisode | undefined,
    resume: boolean,
    auto: boolean,
    applyPreference: boolean,
    remote?: RemotePlayback,
  ) => void;
};

type ResolvedTitle = DetailProps & { data: BpDetailData };

export function BpDetail(props: DetailProps) {
  const data = useBpDetail(props.metaId);
  // Only provider anime IDs need the season-order, episode progress and
  // tracker subscriptions. A plain series may still have Kitsu video IDs.
  return data.meta?.id && isAnimeId(data.meta.id) ? (
    <AnimeTitle {...props} data={data} />
  ) : (
    <TitlePage {...props} data={data} />
  );
}

function AnimeTitle(props: ResolvedTitle) {
  const anime = useBpAnimeDetail(props.data.meta, { pageActive: props.pageActive });
  return <TitlePage {...props} anime={anime} />;
}

function TitlePage({
  metaId,
  onSelect,
  onSources,
  data,
  anime,
}: ResolvedTitle & { anime?: BpAnimeDetail }) {
  const { meta, detail: tmdbDetail, collection, providers, loading, chains, sourceRatings } = data;
  const t = useBpT();
  // The anime chain resolves the full stream mapping itself, so the id index is
  // only paid for on the path it does not own: a tt or tmdb shell whose videos
  // are Kitsu addon stream ids, and a kitsu title whose provider chain came back
  // empty. Running both costs a second uncached TVDB proxy round trip per title.
  const episodeIds = useBpEpisodeIds(anime?.owns ? null : meta, chains?.episodes);
  const detail = anime?.detail ?? tmdbDetail;
  const cwEntry = useBpLibraryItem(meta?.id ?? "", detail?.imdbId ?? null);
  const { settings } = useSettings();
  const slides = useMemo(() => (meta ? [meta] : []), [meta?.id]);
  const logos = useHeroLogos(slides, settings);
  const [trailer, setTrailer] = useState<string | null>(null);
  const [dialog, setDialog] = useState<string | null>(null);
  const [awardType, setAwardType] = useState<AwardType | null>(null);
  const [download, setDownload] = useState(false);
  const [seasonMenu, setSeasonMenu] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const groundRef = useBpGroundFade(scrollRef, meta?.id);

  const shell: Meta = meta ?? { id: "", type: "movie", name: "" };
  const imdbId = detail?.imdbId ?? (shell.id.startsWith("tt") ? shell.id.split(":")[0] : null);
  const isSeries = shell.type === "series" || shell.type === "anime";
  const title = detail?.title || shell.name;
  const poster = shell.poster ?? detail?.poster;
  const videoMark = useMemo(
    () => (isSeries ? bpResumeMark(meta, cwEntry, episodeIds) : { resumed: false }),
    [meta, cwEntry, isSeries, episodeIds],
  );
  // The kitsu videos on the meta carry no stream mapping, so once the ordered
  // anime episodes exist they own the resume target and Play resolves.
  const savedEpisode = anime?.owns
    ? savedAnimeEpisode(cwEntry, anime.episodes, (ep) => anime.progressFor(ep).watched)
    : null;
  const mark = savedEpisode
    ? { ep: bpAnimePlayEpisode(savedEpisode), resumed: true }
    : isSeries && anime?.resume
      ? anime.resume
      : videoMark;
  // animeDetails remaps an ova or a side entry onto its main series, so the
  // tracker key is the canonical kitsu id and never the shell the user arrived
  // under. Filing a status against the shell writes it onto the wrong title on
  // AniList, MAL and Simkl, and there is no undo for that.
  const trackerMeta = useMemo(
    () =>
      anime?.canonicalId && anime.canonicalId !== shell.id
        ? { ...shell, id: anime.canonicalId }
        : shell,
    [shell, anime?.canonicalId],
  );
  const trackers = useBpTrackers({ meta: trackerMeta, isMovie: shell.type === "movie" });
  const activeTracker = trackers.find((tr) => tr.key === dialog) ?? null;

  // The season strip and the card strip read one state object, because they are
  // two rail rows and neither can own the season the other renders.
  const episodeStrip = useBpEpisodeStrip({
    meta: shell,
    ids: episodeIds,
    tvId: tmdbDetail?.kind === "tv" ? tmdbDetail.id : null,
    imdbId,
    cwEntry,
    enabled: isSeries && !anime?.owns,
  });
  const inLibrary = useInLocalLibrary(meta?.id, [imdbId]);
  const homeServers = useTitleMediaServers(meta?.id, imdbId);
  const awardGroups = useBpTitleAwards(shell, imdbId);
  const recSource = useMoreLikeThis(shell, detail, !anime?.owns);
  const similarSource = useMemo(() => detail?.similar ?? [], [detail]);
  const recommendations = useHideAnimeMetas(recSource);
  const similar = useHideAnimeMetas(similarSource);
  const moreTitle = t("More Like This");
  const similarTitle = t("You Might Also Like");
  const related = useMemo(
    () =>
      [
        { key: "collection", title: collection?.name ?? "", metas: collection?.parts ?? [] },
        { key: "recommendations", title: moreTitle, metas: recommendations },
        { key: "similar", title: similarTitle, metas: similar },
      ].filter((row) => row.metas.length),
    [collection, moreTitle, similarTitle, recommendations, similar],
  );
  const castShelf = useCastShelf(sceneHomeEnabled() && !anime ? detail?.cast : undefined);
  const relatedShelves = useMemo(
    () =>
      sceneHomeEnabled()
        ? related.map(({ key, title, metas }) => ({
            key,
            title,
            wide: false,
            ranked: false,
            items: metas.map((meta) => ({ meta, activate: () => onSelect(meta) })),
          }))
        : [],
    [related, onSelect],
  );
  const shelves = useMemo(
    () => (castShelf ? [castShelf, ...relatedShelves] : relatedShelves),
    [castShelf, relatedShelves],
  );
  // Late ratings, trailer and library updates belong to the hero. Keep
  // unrelated rail elements stable so they don't repaint the entire page.
  const crew = useMemo(() => (detail ? <BpCrewRow detail={detail} /> : null), [detail]);
  const availability = useMemo(() => <BpWatchOnRow providers={providers} />, [providers]);
  const videos = useMemo(
    () => (detail ? <BpVideosRow detail={detail} onPlay={setTrailer} /> : null),
    [detail],
  );
  const facts = useMemo(
    () => (detail ? <BpFacts detail={detail} onOpen={() => setDialog("facts")} /> : null),
    [detail],
  );
  // Artwork last. Awards and the fact panel answer "is this worth my time"
  // and "who made it", and they sat three and six Down presses below three
  // rows of wallpaper.

  const galleries = useMemo<Gallery[]>(
    () => [
      {
        key: "backdrops",
        title: t("Backdrops"),
        images: detail?.gallery.backdrops ?? [],
        shape: "wide",
      },
      { key: "posters", title: t("Posters"), images: detail?.gallery.posters ?? [], shape: "tall" },
      { key: "logos", title: t("Logos"), images: detail?.gallery.logos ?? [], shape: "logo" },
    ],
    [detail?.gallery, t],
  );

  const play = useCallback(
    (
      episode?: PlayEpisode,
      fromStrip = false,
      knownResumeTarget = false,
      remote?: RemotePlayback,
    ) => {
      if (!meta) return;
      // A series with no resolvable episode still must not ask addons for
      // series-level streams, so it falls back to the premiere like the desktop.
      const ep = episode ?? mark.ep ?? (isSeries ? bpEpisodeAt(1, 1, episodeIds) : undefined);
      // resume only unlocks the remembered-stream fast path, so it belongs to the
      // episode the user actually left off on. knownResumeTarget is the caller
      // having named that episode itself, which is the one case where mark is not
      // the authority: it may still be holding the premiere fallback because
      // cwEntry has not landed.
      const onResumeTarget =
        knownResumeTarget ||
        !ep ||
        !mark.ep ||
        (ep.season === mark.ep.season && ep.episode === mark.ep.episode);
      const auto =
        settings.playbackSourcePreference === "online" &&
        (settings.instantPlay || (fromStrip && settings.seasonSourceLock));
      onSources(meta, ep, remote?.resume ?? onResumeTarget, auto, true, remote);
    },
    [
      meta,
      mark.ep,
      isSeries,
      episodeIds,
      settings.playbackSourcePreference,
      settings.instantPlay,
      settings.seasonSourceLock,
      onSources,
    ],
  );
  const episodeCards = useMemo(
    () =>
      isSeries && !anime?.owns ? (
        <BpEpisodeStrip state={episodeStrip} onPlay={(e) => play(e, true)} />
      ) : null,
    [episodeStrip, play, anime?.owns, isSeries],
  );

  const [resolvedTrailer, setResolvedTrailer] = useState<{
    id: string;
    ytId: string;
  } | null>(null);
  useEffect(() => {
    if (!meta) return;
    let alive = true;
    resolveTrailerCandidates(meta, settings.tmdbKey, {
      candidateIds: detail?.trailerCandidates,
      excludedIds: (detail?.extraVideos ?? [])
        .filter((v) => !/^(Trailer|Teaser)$/i.test(v.type))
        .map((v) => v.ytId),
      aliases: detail?.originalTitle ? [detail.originalTitle] : [],
      year: detail?.year,
    }).then((ids) => {
      if (!alive) return;
      const ytId = ids[0];
      setResolvedTrailer((current) =>
        !ytId
          ? null
          : current?.id === meta.id && current.ytId === ytId
            ? current
            : { id: meta.id, ytId },
      );
    });
    return () => {
      alive = false;
    };
  }, [meta, detail, settings.tmdbKey]);
  const trailerYtId = resolvedTrailer?.id === shell.id ? resolvedTrailer.ytId : null;

  const actions = useBpDetailActions({
    meta: shell,
    title,
    poster,
    imdbId,
    isSeries,
    trailerYtId,
    libraryItem: cwEntry,
    // An explicit Sources press is the user asking to choose, so it must not
    // unlock the remembered-stream fast path.
    onSources: () => {
      if (meta) {
        onSources(
          meta,
          mark.ep ?? (isSeries ? bpEpisodeAt(1, 1, episodeIds) : undefined),
          false,
          false,
          false,
        );
      }
    },
    onTrailer: () => {
      if (trailerYtId) setTrailer(trailerYtId);
    },
    onDownload: () => setDownload(true),
    onRate: () => setDialog("rate"),
    onLists: () => setDialog("lists"),
    trackers,
    onTracker: setDialog,
  });

  // A play handed over from the quick panel arrives before the library entry
  // that carries the resume episode, and firing early restarts a series at its
  // premiere.
  const playSeq = useSyncExternalStore(subscribeBpPlay, bpPlayVersion);
  useEffect(() => {
    if (!meta || !bpPlayPending(metaId)) return;
    // A caller that named the episode has already won the race, so there is
    // nothing to wait for and nothing for the premiere fallback to clobber.
    const hinted = bpPlayResumeAt(metaId);
    const id = window.setTimeout(
      () => {
        const intent = takeBpPlayIntent(metaId);
        if (!intent) return;
        const at = intent.resumeAt;
        play(
          at ? bpEpisodeAt(at.season, at.episode, episodeIds) : undefined,
          false,
          !!at,
          intent.remote,
        );
      },
      isSeries && !cwEntry && !hinted ? 500 : 0,
    );
    return () => window.clearTimeout(id);
  }, [meta, metaId, isSeries, cwEntry, playSeq, episodeIds]);

  useEffect(() => {
    if (!meta) return;
    lockBpMeta(meta);
    return unlockBpMeta;
  }, [meta?.id, meta?.background]);

  if (!meta) {
    return (
      <BpPageMessage
        title={loading ? t("Loading...") : t("Couldn't load this title.")}
        body={
          loading
            ? ""
            : t(
                "Harbor couldn't reach the catalog servers. Check the connection and reopen Big Picture.",
              )
        }
        action={t("Go back")}
        onAction={() => runBpBack()}
      />
    );
  }

  // Vertical here was pure geometry, because detail and person were the only BP
  // pages whose rows carried no rail index, and a cast card is tall enough to
  // out-rank the row directly beneath it. Indices come from position in this
  // list, never from arithmetic: a gap in data-bp-rail-row breaks vertical
  // outright. A row that renders nothing keeps its index and is stepped over.
  //
  // One entry, one [data-bp-row]. bpRailStep measures every focusable in an
  // index and takes the first, so the season chips and the episode cards under
  // a single index made the cards unreachable on every multi-season title.
  const rows: Array<{ key: string; node: ReactNode }> = [
    {
      key: "episode-filters",
      node: !isSeries ? null : anime?.owns ? (
        <BpAnimeSeasonChips anime={anime} />
      ) : (
        <BpEpisodeSeasonChips
          state={episodeStrip}
          open={seasonMenu}
          onOpen={() => setSeasonMenu(true)}
        />
      ),
    },
    {
      key: "episodes",
      node: !isSeries ? null : anime?.owns ? (
        <BpAnimeEpisodeStrip anime={anime} onPlay={(e) => play(e, true)} />
      ) : (
        episodeCards
      ),
    },
    { key: "watch-on", node: availability },
    { key: "crew", node: crew },
    {
      key: "cast",
      node: detail ? (
        anime ? (
          <BpAnimeCastRow cast={detail.cast} anime={anime.owns} scope={metaId} />
        ) : (
          <BpCastRow cast={detail.cast} />
        )
      ) : null,
    },
    ...(!castShelf
      ? [{ key: "characters", node: anime ? <BpAnimeCharactersRow anime={anime} /> : null }]
      : []),
    ...related.map(({ key, title, metas }) => ({
      key,
      node: <BpRow title={title} metas={metas} onSelect={onSelect} />,
    })),
    { key: "videos", node: videos },
    { key: "awards", node: <BpAwardsRow groups={awardGroups} onOpen={setAwardType} /> },
    {
      key: "facts",
      node: facts,
    },
  ];

  const openAward = awardGroups.find((g) => g.type === awardType) ?? null;
  const rail = rows.map((r, i) => (
    <div key={r.key} data-bp-rail-row={i} className="empty:hidden">
      {r.node}
    </div>
  ));
  rail.push(
    <BpGalleryRows
      key={metaId + ":gallery"}
      galleries={galleries}
      start={rows.length}
      scope={metaId + ":gallery"}
    />,
  );
  if (shelves.length) {
    const start = rows.findIndex((row) => row.key === shelves[0].key);
    const fallback = rail.slice(start, start + shelves.length);
    rail.splice(
      start,
      shelves.length,
      <BpRelatedShelves
        key="related"
        rows={shelves}
        anime={!!anime}
        inline={{ start, scope: metaId }}
      >
        {fallback}
      </BpRelatedShelves>,
    );
  }

  return (
    <>
      <div ref={groundRef} aria-hidden className="pointer-events-none absolute inset-0 -z-10" />
      <div
        ref={scrollRef}
        data-bp-detail-scroll
        data-bp-scroll-y
        className="relative h-full overflow-y-auto pb-[var(--bp-hint-h)] pt-[var(--bp-page-top)] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <BpDetailHero
          meta={meta}
          detail={detail}
          heroLogo={logos[meta.id]}
          ratingChain={chains?.ratings}
          sourceRatings={sourceRatings}
          imdbId={imdbId}
          inLibrary={inLibrary}
          homeServers={homeServers}
          mark={mark}
          cwEntry={cwEntry}
          actions={actions}
          onPlay={() => play()}
        />

        <div
          data-bp-detail-rail
          className="mt-[clamp(44px,5.5vh,88px)] flex flex-col gap-[var(--bp-row-gap)]"
        >
          {/* empty:hidden, not omission: a row that resolves to nothing keeps its
              index and is stepped over, but an empty flex item still eats a
              --bp-row-gap, which is up to 52px of dead band per silent row. A
              movie opened with no TMDB key nulls five of these at once. */}
          <BpProgressiveList route={`detail:${metaId}`} initial={castShelf ? 4 : 6} batch={2}>
            {rail}
          </BpProgressiveList>
        </div>

        {trailer && <BpTrailer ytId={trailer} title={meta.name} onClose={() => setTrailer(null)} />}
      </div>

      {dialog === "rate" && (
        <BpRateDialog
          target={ratingTarget(
            { id: meta.id, name: title, poster },
            meta.type === "anime" ? "anime" : isSeries ? "series" : "movie",
          )}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "lists" && (
        <BpListDialog
          item={{ id: meta.id, type: meta.type, name: title, poster }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "facts" && detail && (
        <BpFactsDialog detail={detail} title={title} onClose={() => setDialog(null)} />
      )}
      {activeTracker && (
        <BpStatusDialog tracker={activeTracker} title={title} onClose={() => setDialog(null)} />
      )}
      {openAward && (
        <BpAwardDetailDialog
          type={openAward.type}
          entries={openAward.entries}
          onClose={() => setAwardType(null)}
        />
      )}
      {download && <BpStreams meta={meta} intent="download" onClose={() => setDownload(false)} />}
      {seasonMenu && !anime?.owns && episodeStrip.seasons.length > 1 && (
        <BpSeasonMenu
          seasons={episodeStrip.seasons}
          counts={episodeStrip.seasonCounts}
          value={episodeStrip.active}
          onPick={(s) => {
            episodeStrip.onSeason(s);
            setSeasonMenu(false);
          }}
          onClose={() => setSeasonMenu(false)}
        />
      )}
    </>
  );
}
