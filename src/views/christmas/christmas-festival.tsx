import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bookmark, Check, ChevronLeft, ChevronRight } from "lucide-react";
import type { Meta } from "@/lib/cinemeta";
import { CHRISTMAS_ROWS, christmasRowPage } from "@/lib/christmas";
import {
  FESTIVAL,
  festivalFilms,
  festivalMeta,
  NIGHT_MOODS,
  christmasNightPlans,
  runtimeMinutes,
} from "@/lib/christmas-festival";
import { useT } from "@/lib/i18n";
import { useDragScroll } from "@/lib/use-drag-scroll";
import { useView } from "@/lib/view";
import { useSearchActions } from "@/lib/search-context";
import { useInstallFeatures, useInstallFeaturesReady } from "@/lib/features/install";
import { toggleWatchlist, watchlistHas, useInWatchlist } from "@/lib/watchlist";
import { ChristmasImage } from "./christmas-image";
import "./christmas-festival.css";

type Open = (meta: Meta) => void;
const icons = {
  movies: (
    <>
      {" "}
      <path d="M6 13h20v14H6zM6 13 25 7l-2-5L4 8zM10 6l4 4m4-6 4 4" />
      <path d="m13 17 6 3-6 3z" />{" "}
    </>
  ),
  shows: (
    <>
      {" "}
      <rect x="5" y="9" width="22" height="17" rx="2" />
      <path d="M12 5l4 4 5-5M10 29h12M21 13v9M24 15h.1M24 19h.1" />
      <rect x="8" y="12" width="11" height="11" rx="1" />{" "}
    </>
  ),
  books: (
    <>
      {" "}
      <path d="M16 8C12 5 7 5 3 7v19c5-2 9-2 13 1 4-3 8-3 13-1V7c-4-2-9-2-13 1v19M7 12l5 1M7 17l5 1m8-5 5-1m-5 6 5-1" />
      <path d="M23 6v8l-2-2-2 2V6" />{" "}
    </>
  ),
  manga: (
    <>
      {" "}
      <path d="M5 4h22v24H5zM8 8h16v7H8zM8 18h7v7H8zm10 0h6v7h-6zM3 13H1M29 13h2" />
      <path d="m10 11 2-1 2 2 2-1 3 1" />{" "}
    </>
  ),
  music: (
    <>
      {" "}
      <rect x="5" y="5" width="22" height="22" rx="2" transform="rotate(-8 16 16)" />
      <circle cx="16" cy="16" r="8" />
      <circle cx="16" cy="16" r="2" />
      <path d="M11 12a6 6 0 0 1 5-2m4 11a6 6 0 0 1-4 1" />{" "}
    </>
  ),
  plan: (
    <>
      {" "}
      <path d="M5 13h22v15H5zM3 9h26v5H3zM13 9v19m6-19v19M16 9C3 9 7-3 16 9c9-12 13 0 0 0z" />{" "}
    </>
  ),
  world: (
    <>
      {" "}
      <circle cx="16" cy="16" r="12" />
      <ellipse cx="16" cy="16" rx="6" ry="12" />
      <path d="M4 16h24M7 9h18M7 23h18" />{" "}
    </>
  ),
  people: (
    <>
      {" "}
      <circle cx="16" cy="10" r="5" />
      <path d="M6 28v-3a10 10 0 0 1 20 0v3zM3 5h5M5.5 2.5v5M25 4h5m-2.5-2.5v5" />{" "}
    </>
  ),
  carol: (
    <>
      {" "}
      <path d="M16 8C12 5 7 5 3 7v19c5-2 9-2 13 1 4-3 8-3 13-1V7c-4-2-9-2-13 1v19M7 12l5 1M7 17l5 1m8-5 5-1m-5 6 5-1" />
      <path d="M23 6v8l-2-2-2 2V6" />{" "}
    </>
  ),
  short: (
    <>
      {" "}
      <path d="M16 3l3 8 9 1-7 6 2 9-7-5-7 5 2-9-7-6 9-1zM28 3v5M25.5 5.5h5" />{" "}
    </>
  ),
  collections: (
    <>
      {" "}
      <path d="M7 5h18v22H7zM11 9h10M11 13h10M11 17h6M3 9v20h18M27 2v5M24.5 4.5h5" />{" "}
    </>
  ),
  reading: (
    <>
      {" "}
      <path d="M16 8C12 5 7 5 3 7v19c5-2 9-2 13 1 4-3 8-3 13-1V7c-4-2-9-2-13 1v19M7 12l5 1M7 17l5 1m8-5 5-1m-5 6 5-1" />
      <path d="M23 6v8l-2-2-2 2V6" />{" "}
    </>
  ),
} as const;
type IconName = keyof typeof icons;
function FestivalIcon({ name, size = 30 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name]}
    </svg>
  );
}
export function FestivalHeading({ icon, title }: { icon: IconName; title: string }) {
  return (
    <div className="xf-heading">
      <FestivalIcon name={icon} />
      <div>
        <h2>{title}</h2>
      </div>
    </div>
  );
}
const enrich = (m: Meta) => festivalMeta(m.id) ?? m;
function Art({ src }: { src?: string }) {
  return src ? <ChristmasImage src={src} lazy /> : null;
}
function Film({ meta, onOpen }: { meta: Meta; onOpen: Open }) {
  const m = enrich(meta);
  const t = useT();
  return (
    <button className="xf-film" onClick={() => onOpen(m)} type="button">
      <span className="xf-poster">
        <Art src={m.poster} />
        <span className="xf-poster-fallback">{m.name}</span>
        {m.genres?.[0] && <span className="xf-genre">{t(m.genres[0])}</span>}
      </span>
      <strong>{m.name}</strong>
      <small>{[m.releaseInfo, m.runtime].filter(Boolean).join(" · ")}</small>
      {m.imdbRating && (
        <span className="xf-rating">
          <b>IMDb</b> {m.imdbRating}
        </span>
      )}
    </button>
  );
}
function Rail({
  items,
  onOpen,
  scrollable = false,
}: {
  items: Meta[];
  onOpen: Open;
  scrollable?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { handlers } = useDragScroll<HTMLDivElement>({ elementRef: ref });
  const t = useT();
  const [edge, setEdge] = useState({ previous: false, next: false });
  useEffect(() => {
    const el = ref.current;
    if (!el || !scrollable) return;
    const measure = () => {
      const max = Math.max(0, el.scrollWidth - el.clientWidth);
      const pos = Math.abs(el.scrollLeft);
      setEdge({ previous: pos > 2, next: pos < max - 2 });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [scrollable, items.length]);
  const move = (direction: number) => {
    const el = ref.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === "rtl";
    el.scrollBy({
      left: direction * (rtl ? -1 : 1) * el.clientWidth * 0.85,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  };
  return (
    <div className={scrollable ? "xf-rail-shell" : undefined}>
      <div
        ref={ref}
        {...(scrollable ? handlers : {})}
        className={scrollable ? "xf-rail xf-rail-scroll" : "xf-rail"}
        data-tauri-drag-region="false"
      >
        {items.map((m) => (
          <Film key={m.id} meta={m} onOpen={onOpen} />
        ))}
      </div>
      {scrollable && (edge.previous || edge.next) && (
        <div className="xf-rail-controls">
          <button
            type="button"
            aria-label={t("common.previous")}
            disabled={!edge.previous}
            onClick={() => move(-1)}
          >
            <ChevronLeft size={17} className="dir-icon" />
          </button>
          <button
            type="button"
            aria-label={t("common.next")}
            disabled={!edge.next}
            onClick={() => move(1)}
          >
            <ChevronRight size={17} className="dir-icon" />
          </button>
        </div>
      )}
    </div>
  );
}
export function Save({ meta }: { meta: Meta }) {
  const t = useT();
  const saved = useInWatchlist(meta.id);
  return (
    <button
      type="button"
      className="xf-save"
      aria-label={t(saved ? "Remove from watchlist" : "Add to watchlist")}
      aria-pressed={saved}
      onClick={() =>
        toggleWatchlist({
          id: meta.id,
          name: meta.name,
          type: meta.type === "series" ? "series" : "movie",
          poster: meta.poster,
          imdbId: meta.id,
        })
      }
    >
      {saved ? <Check size={19} /> : <Bookmark size={19} />}
    </button>
  );
}
export function FestivalLaunch({ music }: { music: boolean }) {
  const t = useT();
  const f = useInstallFeatures();
  const ready = useInstallFeaturesReady();
  const links = [
    ["movies", "nav.movies", "xf-classics"],
    ["shows", "nav.shows", "xf-shows"],
    ...(ready && f.ebook ? [["books", "christmas.festival.books", "xf-books"]] : []),
    ...(ready && f.manga ? [["manga", "nav.manga", "xf-manga"]] : []),
    ...(music ? [["music", "nav.music", "xf-music"]] : []),
  ];
  return (
    <nav className="xf-launch" aria-label={t("christmas.title")}>
      {links.map(([icon, label, id]) => {
        return (
          <button
            key={id}
            type="button"
            onClick={() =>
              document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "instant" })
            }
          >
            <FestivalIcon name={icon as IconName} size={27} />
            {t(label)}
          </button>
        );
      })}
    </nav>
  );
}
export function NightPlanner({ onOpen }: { onOpen: Open }) {
  const t = useT();
  const [mood, setMood] = useState(1),
    [time, setTime] = useState(2),
    [saved, setSaved] = useState(false),
    [planIndex, setPlanIndex] = useState(0);
  const options = [150, 120, 240, 300, 360];
  const plans = useMemo(
    () =>
      christmasNightPlans(
        festivalFilms(NIGHT_MOODS[mood]!.ids),
        options[time]!,
        time >= 3 ? 3 : time === 2 ? 2 : 1,
      ),
    [mood, time],
  );
  const picks = plans[planIndex] ?? [];
  const total = picks.reduce((n, m) => n + runtimeMinutes(m), 0);
  return (
    <section className="xf-night" id="xf-plan">
      <div className="xf-night-form">
        <small>{t("christmas.title")}</small>
        <h2>{t("christmas.festival.plan")}</h2>
        <p>{t("christmas.festival.planDesc")}</p>
        <h3>{t("christmas.festival.mood")}</h3>
        <div className="xf-options">
          {NIGHT_MOODS.map((x, i) => (
            <button
              type="button"
              key={x.key}
              aria-pressed={mood === i}
              onClick={() => {
                setMood(i);
                setSaved(false);
                setPlanIndex(0);
              }}
            >
              {t(`christmas.row.${x.key}`)}
            </button>
          ))}
        </div>
        <h3>{t("christmas.festival.time")}</h3>
        <div className="xf-options">
          {options.map((minutes, i) => (
            <button
              type="button"
              key={minutes}
              aria-pressed={time === i}
              onClick={() => {
                setTime(i);
                setSaved(false);
                setPlanIndex(0);
              }}
            >
              {i === 0
                ? t("christmas.festival.one")
                : t("christmas.festival.hours", { hours: minutes / 60 })}
            </button>
          ))}
        </div>
      </div>
      <div className="xf-night-result" data-film-count={picks.length}>
        <h3>
          {t(
            picks.length >= 3
              ? "christmas.festival.marathon"
              : picks.length === 2
                ? "christmas.festival.double"
                : "christmas.festival.screening",
          )}
        </h3>
        <p>{t("christmas.festival.duration", { minutes: total })}</p>
        <Rail items={picks} onOpen={onOpen} />
        {plans.length > 1 && (
          <div className="xf-plan-controls">
            <button
              type="button"
              aria-label={t("common.previous")}
              disabled={planIndex === 0}
              onClick={() => {
                setPlanIndex((i) => i - 1);
                setSaved(false);
              }}
            >
              <ChevronLeft className="dir-icon" size={16} />
            </button>
            <span aria-live="polite">
              {planIndex + 1} / {plans.length}
            </span>
            <button
              type="button"
              onClick={() => {
                setPlanIndex((i) => (i + 1) % plans.length);
                setSaved(false);
              }}
            >
              {t("common.next")}
              <ChevronRight className="dir-icon" size={16} />
            </button>
          </div>
        )}
        <button
          className="xf-text-button"
          type="button"
          disabled={!picks.length}
          onClick={() => {
            for (const m of picks)
              if (!watchlistHas(m.id))
                toggleWatchlist({
                  id: m.id,
                  name: m.name,
                  type: "movie",
                  poster: m.poster,
                  imdbId: m.id,
                });
            setSaved(true);
          }}
        >
          {t(saved ? "christmas.festival.saved" : "christmas.festival.save")}
        </button>
      </div>
    </section>
  );
}
export function FestivalCreators({ active, onOpen }: { active: boolean; onOpen: Open }) {
  const t = useT();
  const { openGrid } = useView();
  const [index, setIndex] = useState(0);
  const [auto, setAuto] = useState(false);
  const [focused, setFocused] = useState(false);
  const person = FESTIVAL.people[index]!,
    lead = festivalMeta(person.lead),
    items = festivalFilms(person.ids);
  useEffect(() => {
    if (!active || !auto || focused) return;
    const timer = setInterval(() => {
      if (document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const el = document.getElementById("xf-creators");
      const r = el?.getBoundingClientRect();
      if (r && r.top < window.innerHeight && r.bottom > 0)
        setIndex((i) => (i + 1) % FESTIVAL.people.length);
    }, 9000);
    return () => clearInterval(timer);
  }, [active, auto, focused]);
  return (
    <section
      id="xf-creators"
      onMouseEnter={() => setFocused(true)}
      onMouseLeave={() => setFocused(false)}
    >
      <div className="xf-section-head">
        <FestivalHeading icon="people" title={t("christmas.festival.creators")} />
        <label className="xf-auto">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
          {t("christmas.festival.auto")}
        </label>
      </div>
      <div className="xf-makers">
        <div className="xf-maker-nav">
          {FESTIVAL.people.map((p, i) => (
            <button
              key={p.name}
              type="button"
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
            >
              <Art src={p.portrait} />
              <span>{p.name}</span>
            </button>
          ))}
        </div>
        <div className="xf-maker-feature">
          <div className="xf-maker-stage">
            <Art src={lead?.background} />
            <div>
              <small>{t("christmas.festival.creators")}</small>
              <h3>{person.name}</h3>
              {lead && (
                <span className="xf-maker-caption">
                  {lead.name} · {lead.releaseInfo}
                </span>
              )}
              <button
                className="xf-text-button"
                type="button"
                onClick={() =>
                  openGrid({
                    title: person.name,
                    initial: items,
                    initialPage: 1,
                    fetcher: async (page) => (page === 1 ? items : []),
                  })
                }
              >
                {t("View all")}
              </button>
            </div>
          </div>
          <Rail key={person.name} items={items} onOpen={onOpen} scrollable />
        </div>
      </div>
    </section>
  );
}
function Editorial({
  title,
  items,
  lead,
  onOpen,
  onAll,
  portrait,
}: {
  title: string;
  items: Meta[];
  lead?: Meta;
  onOpen: Open;
  onAll: () => void;
  portrait?: string;
}) {
  const t = useT();
  return (
    <div className="xf-editorial">
      <div className="xf-editorial-intro">
        <Art src={portrait || lead?.background} />
        <div>
          <small>{t("christmas.festival.titles", { count: items.length })}</small>
          <h3>{title}</h3>
          <button type="button" className="xf-text-button" onClick={onAll}>
            {t("View all")}
          </button>
        </div>
      </div>
      <Rail items={items} onOpen={onOpen} scrollable />
    </div>
  );
}
export function FestivalCollections({ onOpen }: { onOpen: Open }) {
  const t = useT();
  const { openGrid } = useView();
  return (
    <section id="xf-collections">
      <FestivalHeading icon="collections" title={t("christmas.festival.collections")} />
      {CHRISTMAS_ROWS.filter((r) => ["animated", "romance", "unusual", "dark"].includes(r.id)).map(
        (row) => (
          <Editorial
            key={row.id}
            title={t(row.title)}
            items={row.metas.map(enrich)}
            lead={enrich(row.metas[0]!)}
            onOpen={onOpen}
            onAll={() =>
              openGrid({
                title: t(row.title),
                initial: row.metas,
                initialPage: 1,
                fetcher: (page) => christmasRowPage(row.id, page),
              })
            }
          />
        ),
      )}
    </section>
  );
}
export function FestivalStars({ onOpen }: { onOpen: Open }) {
  const t = useT();
  const { openGrid } = useView();
  return (
    <section>
      <FestivalHeading icon="people" title={t("christmas.festival.faces")} />
      {FESTIVAL.stars.map((p) => {
        const items = festivalFilms(p.ids);
        return (
          <Editorial
            key={p.name}
            title={p.name}
            portrait={p.portrait}
            items={items}
            lead={festivalMeta(p.lead)}
            onOpen={onOpen}
            onAll={() =>
              openGrid({
                title: p.name,
                initial: items,
                initialPage: 1,
                fetcher: async (page) => (page === 1 ? items : []),
              })
            }
          />
        );
      })}
    </section>
  );
}
export function FestivalPostcards({ onOpen }: { onOpen: Open }) {
  const t = useT();
  return (
    <section>
      <FestivalHeading icon="world" title={t("christmas.festival.postcards")} />
      <div className="xf-postcards">
        {festivalFilms(FESTIVAL.world).map((m, i) => (
          <button key={m.id} type="button" onClick={() => onOpen(m)} className="xf-postcard">
            <span className="xf-postcard-image">
              <Art src={m.poster} />
            </span>
            <span>
              <small>{t(`christmas.festival.place${i}`)}</small>
              <strong>{m.name}</strong>
              <small>
                {m.releaseInfo} · {m.runtime}
              </small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
export function FestivalCarol({ onOpen }: { onOpen: Open }) {
  const t = useT();
  return (
    <section className="xf-carol">
      <FestivalHeading icon="carol" title={t("christmas.festival.carol")} />
      <div className="xf-timeline">
        {festivalFilms(["tt0096061", "tt0104940", "tt1067106", "tt10999120"]).map((m) => (
          <div key={m.id}>
            <div className="xf-year">{m.releaseInfo}</div>
            <Film meta={m} onOpen={onOpen} />
          </div>
        ))}
      </div>
    </section>
  );
}
export function FestivalShelf({
  id,
  title,
  items,
  onOpen,
  icon = "movies",
  tree = false,
}: {
  id?: string;
  title: string;
  items: Meta[];
  onOpen: Open;
  icon?: IconName;
  tree?: boolean;
}) {
  const t = useT();
  const { openGrid } = useView();
  return (
    <section id={id} className="xf-shelf">
      <div className="xf-section-head">
        <FestivalHeading icon={icon} title={title} />
        <button
          className="xf-text-button"
          type="button"
          onClick={() =>
            openGrid({
              title,
              initial: items,
              initialPage: 1,
              fetcher: async (page) => (page === 1 ? items : []),
            })
          }
        >
          {t("View all")}
        </button>
      </div>
      <Rail items={items} onOpen={onOpen} scrollable />
      {tree && (
        <img
          className="xf-tree"
          src={id === "xf-classics" ? "/christmas/lantern.svg" : "/christmas/toy.svg"}
          alt=""
          loading="lazy"
        />
      )}
    </section>
  );
}
export function FestivalAfterDark({ onOpen }: { onOpen: Open }) {
  const t = useT();
  const m = festivalMeta("tt3850590")!;
  return (
    <section className="xf-after-dark">
      <div className="xf-after-art">
        <Art src={m.background} />
      </div>
      <img className="xf-krampus" src="/christmas/goat.svg" alt="" loading="lazy" />
      <div>
        <FestivalIcon name="collections" />
        <h2>{t("christmas.row.dark")}</h2>
        <p>
          {m.name} · {m.releaseInfo}
        </p>
        <button className="xf-primary" type="button" onClick={() => onOpen(m)}>
          {t("View details")}
        </button>
      </div>
    </section>
  );
}
export function FestivalSpecials({ onOpen }: { onOpen: Open }) {
  const t = useT();
  return (
    <section>
      <FestivalHeading icon="short" title={t("christmas.festival.short")} />
      <div className="xf-specials">
        {festivalFilms(FESTIVAL.special).map((m) => (
          <button className="xf-special" key={m.id} type="button" onClick={() => onOpen(m)}>
            <span>
              <Art src={m.poster} />
            </span>
            <span>
              <small>{m.runtime}</small>
              <strong>{m.name}</strong>
              <small>
                {m.releaseInfo} {m.imdbRating && " · IMDb " + m.imdbRating}
              </small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
export function FestivalReading() {
  const t = useT();
  const f = useInstallFeatures(),
    ready = useInstallFeaturesReady();
  const { setQuery, setOpen } = useSearchActions();
  const { openEBook } = useView();
  if (!ready || (!f.ebook && !f.manga)) return null;
  const groups = [
    ...(f.ebook
      ? [
          {
            id: "xf-books",
            icon: "books" as const,
            title: t("christmas.festival.books"),
            items: FESTIVAL.books,
          },
        ]
      : []),
    ...(f.manga
      ? [
          {
            id: "xf-manga",
            icon: "manga" as const,
            title: t("christmas.festival.manga"),
            items: FESTIVAL.manga,
          },
        ]
      : []),
  ];
  return (
    <section className="xf-reading">
      <FestivalHeading icon="reading" title={t("christmas.festival.fireplace")} />
      <div className="xf-reading-shelves">
        {groups.map((group) => (
          <section key={group.id} id={group.id}>
            <FestivalHeading icon={group.icon} title={group.title} />
            <ReadingRail>
              {group.items.map((m) => (
                <button
                  key={m.title}
                  className="xf-film"
                  type="button"
                  onClick={() => {
                    if ("id" in m && typeof m.id === "string" && m.id.startsWith("openlibrary:")) {
                      openEBook(m.id);
                    } else {
                      setQuery(m.title);
                      setOpen(true);
                    }
                  }}
                >
                  <span className="xf-poster">
                    <Art src={m.cover} />
                    <span className="xf-poster-fallback">{m.title}</span>
                  </span>
                  <strong>{m.title}</strong>
                  <small>
                    {m.year} · {m.author}
                  </small>
                </button>
              ))}
            </ReadingRail>
          </section>
        ))}
      </div>
    </section>
  );
}

function ReadingRail({ children }: { children: ReactNode }) {
  const { ref, handlers } = useDragScroll<HTMLDivElement>();
  return (
    <div ref={ref} {...handlers} className="xf-reading-rail" data-tauri-drag-region="false">
      {children}
    </div>
  );
}
