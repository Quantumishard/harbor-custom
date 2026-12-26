import { useEffect, useMemo, useRef, useState } from "react";
import { BackToTop } from "@/components/back-to-top";
import { useT } from "@/lib/i18n";
import { useSessionState } from "@/lib/session-state";
import { useScrollMemory, useView } from "@/lib/view";
import {
  fetchRankManifest,
  type HarborRankExplanation,
  type PeopleDept,
  type PersonRankEntry,
  type RankManifest,
  type RankSource,
} from "@/lib/harbor-rank";
import { isHarborExplanation, usePeopleRankings } from "@/lib/people-rankings";
import { BornToday } from "./people/born-today";
import { PeopleSourceSwitch } from "./people/people-source-switch";
import { PeopleFilterBar } from "./people/people-filter-bar";
import { PeopleRankList } from "./people/people-rank-list";
import { PeopleHero, PeopleHeroSkeleton } from "./people/people-hero";
import { PeopleJumpIndex, presentBands } from "./people/people-tier-band";
import { useTabsPlace } from "./people/use-tabs-place";
import { HowHarborRankWorks } from "./people/how-harbor-rank-works";

type Country = {
  iso: string;
  name: string;
  code?: string | null;
  depts?: Partial<Record<PeopleDept, number>>;
  file?: boolean;
  enough?: boolean;
};
type Person = HarborRankExplanation | PersonRankEntry;

type PeopleInit = {
  source?: RankSource;
  dept?: PeopleDept;
  focusSource?: boolean;
  nonce: number;
} | null;

function heroHasArt(person: Person, source: RankSource): boolean {
  if (source === "harbor") return true;
  if (person.profilePath) return true;
  return "knownFor" in person && (person.knownFor?.length ?? 0) > 0;
}

export function PeopleView({ init }: { init: PeopleInit }) {
  const t = useT();
  const { openPerson, openMeta, openSettings, topKind } = useView();
  const scrollRef = useRef<HTMLElement>(null);

  const [source, setSource] = useSessionState<RankSource>(
    "people.source",
    init?.source ?? "harbor",
  );
  const [dept, setDept] = useSessionState<PeopleDept>("people.department", init?.dept ?? "Acting");
  const [country, setCountry] = useSessionState<string | null>("people.country", null);
  const [genre, setGenre] = useSessionState<string | null>("people.genre", null);
  const [query, setQuery] = useSessionState<string>("people.query", "");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [explainOpen, setExplainOpen] = useState(false);
  const [countries, setCountries] = useState<Country[]>([]);
  const [sources, setSources] = useState<RankSource[] | null>(null);
  const [manifest, setManifest] = useState<RankManifest | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const active = topKind === "people";
  useScrollMemory("people", scrollRef, active);

  useEffect(() => {
    let cancelled = false;
    fetchRankManifest().then((m) => {
      if (cancelled || !m) return;
      setManifest(m);
      if (m.countries) setCountries(m.countries);
      if (Array.isArray(m.sources) && m.sources.length > 0) setSources(m.sources);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!init) return;
    if (init.source) setSource(init.source);
    if (init.dept) setDept(init.dept);
    if (init.focusSource) {
      const el = scrollRef.current;
      el?.scrollTo({ top: 0, behavior: "auto" });
      requestAnimationFrame(() => el?.scrollTo({ top: 0, behavior: "auto" }));
    }
  }, [init?.nonce]);

  const lastFilterKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const key = `${source}\u0000${dept}\u0000${country ?? ""}\u0000${genre ?? ""}`;
    if (lastFilterKeyRef.current === null) {
      lastFilterKeyRef.current = key;
      return;
    }
    if (lastFilterKeyRef.current === key) return;
    lastFilterKeyRef.current = key;
    setExpandedId(null);
  }, [source, dept, country, genre]);

  const countryEntry = useMemo(
    () => (country ? countries.find((c) => c.iso === country) : undefined),
    [countries, country],
  );
  const serverCountry =
    countryEntry?.file && countryEntry.code ? countryEntry.code.toLowerCase() : null;
  const { status, people } = usePeopleRankings({
    source,
    dept,
    country: source === "harbor" ? serverCountry : null,
    nonce: reloadNonce,
  });
  const { tabsRef, hold, whenScrolled } = useTabsPlace(scrollRef, {
    list: `${source}\u0000${dept}\u0000${source === "harbor" ? serverCountry : ""}`,
    people,
    loading: status === "loading",
  });
  const choose =
    <T,>(now: T, set: (next: T) => void) =>
    (next: T) => {
      if (next === now) return;
      hold();
      set(next);
    };

  const filtered = useMemo<Person[]>(() => {
    const q = query.trim().toLowerCase();
    const all = people as Person[];
    if (!q && !genre && !country) return all;
    let base = all.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (country && !serverCountry && p.country !== country) return false;
      if (genre) {
        if (p.genreScores) return (p.genreScores[genre] ?? 0) > 0;
        return (p.genres ?? []).includes(genre);
      }
      return true;
    });
    if (genre) {
      base = [...base].sort(
        (a, b) => (b.genreScores?.[genre] ?? 0) - (a.genreScores?.[genre] ?? 0),
      );
    }
    return base.map((p, i) => ({ ...p, rank: i + 1 }));
  }, [people, query, genre, country]);

  const heroCandidate = filtered[0];
  const heroEligible = (status === "ready" || status === "offline") && query.trim() === "";
  const heroShown = heroEligible && !!heroCandidate && heroHasArt(heroCandidate, source);
  const heroWaiting = status === "loading" && query.trim() === "";

  const topScore = useMemo(() => {
    if (source !== "harbor") return null;
    for (const p of filtered) if (isHarborExplanation(p) && p.score !== null) return p.score;
    return null;
  }, [filtered, source]);

  const bands = useMemo(() => {
    const explained = source === "harbor" ? (filtered as HarborRankExplanation[]) : null;
    const rankedAll: Person[] = explained ? explained.filter((p) => p.score !== null) : filtered;
    const body =
      heroShown && heroCandidate ? rankedAll.filter((p) => p.id !== heroCandidate.id) : rankedAll;
    return presentBands(body.map((p) => p.rank));
  }, [filtered, source, heroShown, heroCandidate]);

  return (
    <main
      ref={scrollRef}
      {...whenScrolled}
      className="absolute inset-0 z-40 overflow-y-auto bg-canvas"
    >
      <div className="relative isolate">
        {heroShown && heroCandidate ? (
          <>
            <h1 className="sr-only">{t("Top People")}</h1>
            <PeopleHero
              person={heroCandidate}
              source={source}
              total={filtered.length}
              onOpenPerson={openPerson}
              onOpenMeta={openMeta}
              onExplain={() => setExplainOpen(true)}
            />
          </>
        ) : heroWaiting ? (
          <>
            <h1 className="sr-only">{t("Top People")}</h1>
            <PeopleHeroSkeleton scored={source === "harbor"} />
          </>
        ) : (
          <header className="flex flex-col justify-end px-12 pb-6 pt-28">
            <h1 className="font-display text-[76px] font-medium leading-[0.95] tracking-tight text-ink">
              {t("Top People")}
            </h1>
          </header>
        )}

        <div ref={tabsRef} className="flex flex-wrap items-start justify-between gap-3 px-12">
          <PeopleSourceSwitch
            source={source}
            sources={sources}
            onSource={choose(source, setSource)}
            onExplain={() => setExplainOpen(true)}
          />
          <PeopleJumpIndex bands={bands} scrollRef={scrollRef} />
        </div>

        <div className="px-12">
          <BornToday manifest={manifest} onOpenPerson={openPerson} />
        </div>

        {/* A sticky line cannot leave its parent: this box keeps it off the picture and the tabs. */}
        <div>
          <div className="px-12 pb-6 pt-6">
            <PeopleRankList
              key={`${source}:${dept}:${country ?? "all"}:${genre ?? "all"}`}
              status={status}
              people={filtered}
              source={source}
              topScore={topScore}
              heroId={heroShown && heroCandidate ? heroCandidate.id : null}
              expandedId={expandedId}
              onToggleExpand={(id) => setExpandedId((cur) => (cur === id ? null : id))}
              onOpenPerson={openPerson}
              onOpenMeta={openMeta}
              onClearFilters={() => {
                if (country || genre) hold();
                setQuery("");
                setCountry(null);
                setGenre(null);
              }}
              onOpenSettings={() => openSettings("library", "providers", "Metadata providers")}
              onRetry={() => setReloadNonce((n) => n + 1)}
            />
          </div>

          <div className="sticky bottom-0 z-30 px-12 pb-4 pt-3">
            <div className="rounded-2xl bg-canvas/95 px-5 shadow-[0_-8px_28px_-16px_rgba(0,0,0,0.55)] ring-1 ring-edge-soft backdrop-blur">
              <PeopleFilterBar
                dept={dept}
                onDept={choose(dept, setDept)}
                country={country}
                onCountry={choose(country, setCountry)}
                genre={genre}
                onGenre={choose(genre, setGenre)}
                query={query}
                onQuery={setQuery}
                countries={countries}
                resultCount={
                  query.trim() || genre || country
                    ? { shown: filtered.length, total: people.length }
                    : null
                }
              />
            </div>
          </div>
        </div>
      </div>

      <HowHarborRankWorks open={explainOpen} onClose={() => setExplainOpen(false)} />
      <BackToTop scrollRef={scrollRef} />
    </main>
  );
}
