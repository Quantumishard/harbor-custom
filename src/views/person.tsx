import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BackToTop } from "@/components/back-to-top";
import { NothingCame } from "@/components/nothing-came";
import { TmdbNudge } from "@/components/nudge";
import { PickCard } from "@/components/pick-card";
import { Poster } from "@/components/poster";
import { Row } from "@/components/row";
import { movieWatchedVersion, subscribeMovieWatched } from "@/lib/movie-watched";
import {
  creditToMeta,
  tmdbPerson,
  tmdbPersonCached,
  type PersonDetail,
} from "@/lib/providers/tmdb";
import { tmdbDepartmentLabelKey } from "@/lib/providers/tmdb/tmdb-people";
import { AwardDetailModal } from "@/components/award-detail-modal";
import { awardSummary, type AwardType, useAwards } from "@/lib/providers/wikidata";
import { mergeBundledPersonAwards } from "@/lib/awards-history";
import { useRankings } from "@/lib/rankings";
import { useTmdbPageSettings } from "@/lib/tmdb-page-settings";
import { useTopRankModal, type TopRankDept } from "@/lib/top-rank-modal";
import { useScrollMemory, useView } from "@/lib/view";
import { useT } from "@/lib/i18n";
import { AwardLaurelStrip } from "./person/award-laurel-strip";
import { Bio } from "./person/bio";
import { CollaboratorRail } from "./person/collaborator-rail";
import { FilmRow } from "./person/film-row";
import { FilmographyBar } from "./person/filmography-bar";
import { useCollaborators } from "./person/use-collaborators";
import {
  rankByRating,
  TOP_PERFORMANCE_COUNT,
  TOP_PERFORMANCE_MIN,
  type FilmographySort,
} from "./person/filmography-rank";
import { buildFilmography, signatureFilms } from "./person/filmography-groups";
import { filmographyCompletion } from "./person/filmography-completion";
import { TopPerformancesRow } from "./person/top-performances-row";
import { BirthdayLink, PlaceLink } from "./person/person-meta-links";
import { rankedPerson } from "./person/ranked-person";
import {
  calcAge,
  dedupe,
  dedupeByMedia,
  fmtDate,
  isCameoOrGuest,
  notableScore,
} from "./person/person-utils";

export function PersonView({ personId }: { personId: number }) {
  const t = useT();
  const settings = useTmdbPageSettings();
  const { rank } = useRankings();
  const { openMeta } = useView();
  const { open: openTopRank } = useTopRankModal();
  const initialCached = tmdbPersonCached(personId);
  const [person, setPerson] = useState<PersonDetail | null>(initialCached ?? null);
  const [loading, setLoading] = useState(!initialCached && !!settings.tmdbKey);
  const ranked = useMemo(
    () => (person ? null : rankedPerson(personId, settings.tmdbKey)),
    [person, personId, settings.tmdbKey],
  );
  const name = person?.name ?? ranked?.name;
  const [attempt, setAttempt] = useState(0);
  const nothingCame =
    !loading && !!settings.tmdbKey && !person && !(ranked && ranked.titles.length > 0);
  const department = person ? person.knownForDepartment : ranked?.department;
  const departmentKey = department ? tmdbDepartmentLabelKey(department) : undefined;
  const departmentLabel = department ? (departmentKey ? t(departmentKey) : department) : null;
  const scrollRef = useRef<HTMLElement>(null);
  const personRank = rank(personId, department ?? "Acting");
  const liveAwards = useAwards(person?.imdbId ?? undefined);
  const awardEntries = useMemo(
    () => mergeBundledPersonAwards(liveAwards, name),
    [liveAwards, name],
  );
  const awardChips = useMemo(() => awardSummary(awardEntries), [awardEntries]);
  const [openAward, setOpenAward] = useState<{ type: AwardType; anchor: DOMRect } | null>(null);
  const [sort, setSort] = useState<FilmographySort>("popularity");
  const [minRating, setMinRating] = useState(0);
  const openAwardEntries = useMemo(
    () => (openAward && awardEntries ? awardEntries.filter((e) => e.type === openAward.type) : []),
    [openAward, awardEntries],
  );
  useScrollMemory(`person:${personId}`, scrollRef);

  useEffect(() => {
    let cancelled = false;
    const cached = tmdbPersonCached(personId);
    if (cached) {
      setPerson(cached);
      setLoading(false);
      return;
    }
    setPerson(null);
    setLoading(!!settings.tmdbKey);
    if (!settings.tmdbKey) return;
    tmdbPerson(settings.tmdbKey, personId).then((p) => {
      if (cancelled) return;
      setPerson(p);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [personId, settings.tmdbKey, attempt]);

  const sortedCast = useMemo(
    () => (person ? dedupe(person.cast).sort((a, b) => b.popularity - a.popularity) : []),
    [person],
  );
  const sortedCrew = useMemo(
    () => (person ? person.crew.slice().sort((a, b) => b.popularity - a.popularity) : []),
    [person],
  );

  const knownFor = useMemo(() => {
    if (!person) return [];
    const dept = person.knownForDepartment;
    const pool =
      dept === "Acting" || !dept
        ? sortedCast.filter((c) => !isCameoOrGuest(c))
        : dedupeByMedia(sortedCrew.filter((c) => c.department === dept));
    return pool
      .slice()
      .sort((a, b) => notableScore(b) - notableScore(a))
      .slice(0, 12);
  }, [sortedCast, sortedCrew, person]);
  const topPerformances = useMemo(
    () =>
      rankByRating(
        sortedCast.filter((c) => !isCameoOrGuest(c)),
        TOP_PERFORMANCE_COUNT,
      ),
    [sortedCast],
  );
  const collaborators = useCollaborators(person);

  const film = useMemo(
    () => buildFilmography(sortedCast, sortedCrew, sort, minRating),
    [sortedCast, sortedCrew, sort, minRating],
  );
  const watchedVersion = useSyncExternalStore(
    subscribeMovieWatched,
    movieWatchedVersion,
    movieWatchedVersion,
  );
  const completion = useMemo(
    () => filmographyCompletion(signatureFilms(person?.knownForDepartment, sortedCast, sortedCrew)),
    [person?.knownForDepartment, sortedCast, sortedCrew, watchedVersion],
  );

  const profilePath = person ? person.profilePath : ranked?.profilePath;
  const photo = profilePath ? `https://image.tmdb.org/t/p/h632${profilePath}` : undefined;
  const backdrop = knownFor.find((c) => c.background)?.background;

  const age = person?.birthday ? calcAge(person.birthday, person.deathday) : null;

  return (
    <main ref={scrollRef} className="absolute inset-0 z-40 overflow-y-auto bg-canvas">
      <div className="relative isolate">
        {backdrop && (
          <div
            aria-hidden
            className="harbor-bleed-stremio pointer-events-none absolute inset-x-0 top-0 -z-10 h-[70vh] overflow-hidden"
          >
            <div
              className="absolute inset-0 scale-110"
              style={{
                backgroundImage: `url(${backdrop})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                filter: "blur(80px) saturate(1.3)",
                opacity: 0.45,
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-b from-canvas/40 via-canvas/70 to-canvas" />
          </div>
        )}

        <div className="relative flex flex-col gap-12 px-12 pb-12 pt-28 lg:flex-row lg:items-center lg:gap-14">
          <div className="w-64 shrink-0 lg:w-72">
            <div className="overflow-hidden rounded-2xl shadow-[0_20px_60px_-15px_rgba(0,0,0,0.7)]">
              <Poster src={photo} seed={String(personId)} ratio="portrait" />
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-5 pb-2">
            <div className="flex items-center gap-3">
              {departmentLabel && (
                <span className="text-[12.5px] font-medium uppercase tracking-[0.22em] text-ink-subtle">
                  {departmentLabel}
                </span>
              )}
              {personRank && (
                <button
                  type="button"
                  onClick={() => openTopRank((department as TopRankDept) ?? "Acting")}
                  className="flex items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.14em] text-accent transition-all hover:scale-105 hover:border-accent/60 hover:bg-accent/20"
                  title={t("Open Top 100 {dept}", { dept: departmentLabel ?? t("Actors") })}
                >
                  {t("Top {n}", { n: personRank })}
                </button>
              )}
            </div>
            <h1 className="font-display text-[88px] font-medium leading-[0.95] tracking-tight text-ink">
              {name ?? (loading || nothingCame ? "" : t("Unknown"))}
            </h1>
            {nothingCame && (
              <NothingCame
                title={t("Could not load this profile")}
                onRetry={() => setAttempt((n) => n + 1)}
              />
            )}

            <div className="flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-ink-muted">
              {person?.birthday && <BirthdayLink birthday={person.birthday} age={age} />}
              {person?.deathday && (
                <span>{t("Died {date}", { date: fmtDate(person.deathday) })}</span>
              )}
              {person?.placeOfBirth && <PlaceLink place={person.placeOfBirth} />}
            </div>

            {awardChips.length > 0 && (
              <AwardLaurelStrip
                chips={awardChips}
                onOpen={(type, rect) => setOpenAward({ type, anchor: rect })}
              />
            )}

            {person?.biography && (
              <Bio
                text={person.biography}
                credits={person ? [...person.cast, ...person.crew] : []}
                onOpenCredit={(c) => openMeta(creditToMeta(c))}
              />
            )}
          </div>
        </div>
      </div>

      <div className="relative z-10 flex flex-col gap-14 px-12 pb-24 pt-6">
        {loading && (
          <div className="h-[260px] animate-pulse rounded-2xl border border-edge-soft bg-elevated/30" />
        )}

        {knownFor.length > 0 && (
          <FilmRow
            scrollKey={`person:${personId}:known`}
            title={t("Known For")}
            credits={knownFor}
            showRole={false}
          />
        )}
        {!loading && ranked && ranked.titles.length > 0 && (
          <Row scrollKey={`person:${personId}:ranked`} title={t("Known For")}>
            {ranked.titles.map((meta) => (
              <PickCard key={meta.id} meta={meta} />
            ))}
          </Row>
        )}
        {!settings.tmdbKey && <TmdbNudge />}
        {topPerformances.length >= TOP_PERFORMANCE_MIN && (
          <TopPerformancesRow scrollKey={`person:${personId}:top`} credits={topPerformances} />
        )}
        <CollaboratorRail scrollKey={`person:${personId}:collaborators`} people={collaborators} />

        {film.total > 0 && (
          <div className="flex flex-col gap-14">
            <FilmographyBar
              sort={sort}
              onSort={setSort}
              minRating={minRating}
              onMinRating={setMinRating}
              resultCount={{ shown: film.shownTotal, total: film.total }}
              completion={completion}
            />
            {film.movies.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:movies`}
                title={t("Movies · {n}", { n: film.movies.length })}
                credits={film.movies}
                showRole
              />
            )}
            {film.shows.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:shows`}
                title={t("TV Shows · {n}", { n: film.shows.length })}
                credits={film.shows}
                showRole
              />
            )}
            {film.directing.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:directing`}
                title={t("Directing")}
                credits={film.directing}
                showRole
              />
            )}
            {film.writing.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:writing`}
                title={t("Writing")}
                credits={film.writing}
                showRole
              />
            )}
            {film.producing.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:producing`}
                title={t("Producing")}
                credits={film.producing}
                showRole
              />
            )}
            {film.cinematography.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:cinematography`}
                title={t("Cinematography")}
                credits={film.cinematography}
                showRole
              />
            )}
            {film.editing.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:editing`}
                title={t("Editing")}
                credits={film.editing}
                showRole
              />
            )}
            {film.productionDesign.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:production-design`}
                title={t("Production Design")}
                credits={film.productionDesign}
                showRole
              />
            )}
            {film.costume.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:costume`}
                title={t("Costume Design")}
                credits={film.costume}
                showRole
              />
            )}
            {film.otherCrew.length > 0 && (
              <FilmRow
                scrollKey={`person:${personId}:other`}
                title={t("Other Work")}
                credits={film.otherCrew}
                showRole
              />
            )}
            {film.shownTotal === 0 && (
              <div className="rounded-2xl border border-dashed border-edge px-6 py-12 text-center text-[14px] text-ink-muted">
                {t("No titles clear that rating.")}
              </div>
            )}
          </div>
        )}

        {!loading && person && film.total === 0 && knownFor.length === 0 && (
          <div className="rounded-2xl border border-dashed border-edge px-6 py-12 text-center text-[14px] text-ink-muted">
            {t("No filmography on record.")}
          </div>
        )}
      </div>
      <BackToTop scrollRef={scrollRef} />
      {openAward && (
        <AwardDetailModal
          type={openAward.type}
          entries={openAwardEntries}
          anchor={openAward.anchor}
          onClose={() => setOpenAward(null)}
        />
      )}
    </main>
  );
}
