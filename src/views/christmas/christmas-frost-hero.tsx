import { useEffect, useState, type ReactNode } from "react";
import { meta as cinemetaMeta, type Meta } from "@/lib/cinemeta";
import { christmasPick, countdownParts, daysToChristmas, todaysDoor } from "@/lib/christmas";
import { festivalMeta } from "@/lib/christmas-festival";
import { useT } from "@/lib/i18n";
import { useLocalizedOverview } from "@/lib/use-localized-overview";
import { Save } from "./christmas-festival";
import { ChristmasImage } from "./christmas-image";
import "./christmas-frost.css";

function Countdown({ date }: { date: Date }) {
  const t = useT();
  const days = daysToChristmas(date);
  // With no number to count, the greeting takes its place at the same weight.
  if (days === null || days === 0) {
    const greeting = days === 0 ? t("Merry Christmas") : t("christmas.festival.title");
    return <h1 className="xf-count-greeting">{greeting}</h1>;
  }
  const text =
    days === 1
      ? t("{count} day to Christmas", { count: days })
      : t("{count} days to Christmas", { count: days });
  const parts = countdownParts(text, days);
  if (!parts) return <h1>{text}</h1>;
  const [before, after] = parts;
  return (
    <h1>
      {before && (
        <span className="xf-count-before" data-spaced={/\s$/.test(before) || undefined}>
          {before}
        </span>
      )}
      {/* The space after the number goes on the number, so words that wrap start flush. */}
      <span className="xf-count-number" data-spaced={(after && /^\s/.test(after)) || undefined}>
        {days}
      </span>
      {after && <span className="xf-count-after">{after}</span>}
    </h1>
  );
}

/** Cinemeta's description of today's film; only the answer for the film still shown is kept. */
function useStory(pick: Meta): string | undefined {
  const [story, setStory] = useState<{ id: string; text?: string }>();
  useEffect(() => {
    let alive = true;
    void cinemetaMeta(pick.type === "series" ? "series" : "movie", pick.id)
      .then((full) => {
        if (alive) setStory({ id: pick.id, text: full?.description });
      })
      .catch(() => {
        /* The tagline stays when Cinemeta cannot be reached. */
      });
    return () => {
      alive = false;
    };
  }, [pick.id, pick.type]);
  const description = story?.id === pick.id ? story.text : undefined;
  return useLocalizedOverview({ ...pick, description }, true);
}

/** The top of the Christmas page: the countdown, and today's film in one frosted card. */
export function ChristmasFrostHero({
  date,
  onOpen,
  children,
}: {
  date: Date;
  onOpen: (meta: Meta) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const pick = christmasPick(date);
  const m = festivalMeta(pick.id) ?? pick;
  const story = useStory(m);
  // Up to Christmas Eve the pick is the day's advent door; after it, a listed title for the day.
  const isDoor = todaysDoor(date) > 0;
  return (
    <header className="xf-frost" data-tauri-drag-region>
      <div className="xf-count">
        <Countdown date={date} />
      </div>
      {/* Today's film is named once, in this card; the countdown has the page's name. */}
      <div className="xf-panel">
        {m.poster && (
          <span className="xf-panel-glow" aria-hidden="true">
            <ChristmasImage src={m.poster} />
          </span>
        )}
        {/* The name sits under the poster, so a poster that fails to load leaves the name. */}
        <span className="xf-panel-poster">
          <span className="xf-panel-poster-name" dir="auto" aria-hidden="true">
            {m.name}
          </span>
          {m.poster && <ChristmasImage src={m.poster} />}
        </span>
        <div className="xf-panel-copy">
          <p className="xf-overline">
            {isDoor ? t("christmas.advent.behind") : t("christmas.pick.eyebrow")}
          </p>
          <h2>
            <bdi>{m.name}</bdi>
          </h2>
          <p className="xf-panel-meta">
            {[m.releaseInfo, m.runtime, ...(m.genres ?? []).slice(0, 2).map((g) => t(g))]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="xf-panel-story" dir="auto">
            {story || t("christmas.tagline")}
          </p>
          <div className="xf-actions">
            <button className="xf-primary" type="button" onClick={() => onOpen(m)}>
              {t("View details")}
            </button>
            <Save meta={m} />
          </div>
        </div>
      </div>
      {/* After the card in the page's order, so View details comes first; drawn under the count. */}
      {children && <div className="xf-jumps">{children}</div>}
    </header>
  );
}
