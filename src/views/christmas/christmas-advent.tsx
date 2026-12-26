import { useMemo, type CSSProperties } from "react";
import type { Meta } from "@/lib/cinemeta";
import { adventDoorsOpen, CHRISTMAS_ADVENT } from "@/lib/christmas";
import { useT, useUiLanguage } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { ChristmasImage } from "./christmas-image";
import "./christmas-advent.css";

/** The earlier doors open in a quick wave that never runs long; today's door opens after it. */
const WAVE_STEP_MS = 60;
const WAVE_MAX_MS = 600;
const TODAY_PAUSE_MS = 300;

function giftDelay(index: number, isToday: boolean): number {
  const wave = Math.min(index * WAVE_STEP_MS, WAVE_MAX_MS);
  return isToday ? wave + TODAY_PAUSE_MS : wave;
}

/**
 * A door per December day up to the 24th; a door stays shut until its day comes. Each visit
 * (`entryToken`) wraps the open doors as presents again, and they unwrap one after another.
 */
export function ChristmasAdvent({
  date,
  onOpen,
  entryToken = 0,
}: {
  date: Date;
  onOpen: (meta: Meta) => void;
  entryToken?: number;
}) {
  const t = useT();
  const { settings } = useSettings();
  const language = useUiLanguage();
  const open = adventDoorsOpen(date);
  const today = date.getDate();
  const dayLabel = useMemo(
    () => new Intl.DateTimeFormat(language, { day: "numeric", month: "long" }),
    [language],
  );

  return (
    <section className="christmas-advent" aria-label={t("christmas.advent.title")}>
      <div className="christmas-advent-head">
        <h2 style={{ "--row-title-scale": settings.rowTitleScale } as CSSProperties}>
          {t("christmas.advent.title")}
        </h2>
        <p>{t("christmas.advent.subtitle")}</p>
      </div>
      <ol className="christmas-advent-grid">
        {CHRISTMAS_ADVENT.map((meta, index) => {
          const day = index + 1;
          if (day > open) {
            const opens = t("christmas.advent.locked", {
              date: dayLabel.format(new Date(date.getFullYear(), 11, day)),
            });
            return (
              <li key={meta.id}>
                <span className="christmas-door" role="img" aria-label={opens} title={opens}>
                  <span className="christmas-door-number" aria-hidden="true">
                    {day}
                  </span>
                </span>
              </li>
            );
          }
          return (
            <li key={meta.id}>
              <button
                type="button"
                className="christmas-door is-open"
                data-today={day === today ? "" : undefined}
                aria-current={day === today ? "date" : undefined}
                onClick={() => onOpen(meta)}
                aria-label={t("christmas.advent.door", { day, name: meta.name })}
                title={meta.name}
              >
                {/* The poster covers the name; the name is what is left when it cannot be loaded. */}
                <span className="christmas-door-name" aria-hidden="true">
                  {meta.name}
                </span>
                {meta.poster && <ChristmasImage src={meta.poster} lazy />}
                <span
                  key={entryToken}
                  className="christmas-door-gift"
                  aria-hidden="true"
                  style={
                    { "--gift-delay": `${giftDelay(index, day === today)}ms` } as CSSProperties
                  }
                >
                  <span className="christmas-gift-paper is-start" />
                  <span className="christmas-gift-paper is-end" />
                  <span className="christmas-gift-ribbon is-down" />
                  <span className="christmas-gift-ribbon is-across" />
                  <span className="christmas-gift-bow" />
                </span>
                {/* Today's word joins the day's number, so it never covers the poster. */}
                <span className="christmas-door-day" aria-hidden="true">
                  {day === today ? (
                    <>
                      <span>{day}</span>
                      <span className="christmas-door-day-word">{t("christmas.advent.today")}</span>
                    </>
                  ) : (
                    day
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
