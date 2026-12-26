import { isTvBuild } from "@/lib/platform";
import { Star } from "lucide-react";
import { Facts } from "@/components/facts";
import { Play } from "@/components/icons/play-filled";
import type { SearchResults } from "@/lib/search";
import { AwardChips } from "@/components/award-chips";
import { ResultPoster } from "./result-poster";
import { useLocalizedOverview } from "@/lib/use-localized-overview";
import { useT } from "@/lib/i18n";
import { useView } from "@/lib/view";
import { useContextMenu } from "@/lib/context-menu";

/** Holds the card's place while slower sources can still name a top match. */
export function TopMatchPlaceholder() {
  return (
    <section
      aria-hidden
      data-search-top-match
      className="overflow-hidden rounded-2xl border border-edge-soft bg-elevated"
    >
      <div className="flex w-full items-center gap-5 p-4">
        <div
          data-search-result-image
          className="aspect-[2/3] w-[104px] shrink-0 rounded-xl bg-raised"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <span className="h-6 w-1/3 rounded-md bg-raised" />
          <span className="h-4 w-1/5 rounded-md bg-raised" />
        </div>
      </div>
    </section>
  );
}

export function TopMatch({
  match,
  onClose,
  collection,
}: {
  match: NonNullable<SearchResults["topMatch"]>;
  onClose: () => void;
  collection?: { name: string; onOpen: () => void };
}) {
  const { openMeta } = useView();
  const { open } = useContextMenu();
  const t = useT();
  const yearTxt = match.meta.releaseInfo ?? "";
  const rating = match.voteAverage && match.voteAverage > 0 ? match.voteAverage.toFixed(1) : null;
  const synopsis = (useLocalizedOverview(match.meta) ?? "").trim();

  const handleOpen = () => {
    openMeta(match.meta);
    onClose();
  };

  return (
    <section
      data-search-top-match
      className="overflow-hidden rounded-2xl border border-edge-soft bg-elevated"
    >
      <div
        onContextMenu={(event) => open(event, { kind: "meta", meta: match.meta })}
        className="group relative flex w-full items-center gap-5 p-4 text-start transition-colors duration-150 hover:bg-raised has-[>button:active]:scale-[0.997]"
      >
        {/* It lies over the whole card, and the buttons for an award and a collection lie over it:
            a button cannot hold other buttons. */}
        <button
          type="button"
          onClick={handleOpen}
          aria-label={t("Open {name}", { name: match.meta.name })}
          className="absolute inset-0 z-[1]"
        />
        <div
          data-search-result-image
          className="relative aspect-[2/3] w-[104px] shrink-0 overflow-hidden rounded-xl ring-1 ring-edge-soft"
        >
          <ResultPoster
            width={isTvBuild() ? 104 : undefined}
            id={match.meta.id}
            type={match.meta.type}
            poster={match.meta.poster}
            className="block h-full w-full"
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-accent">
            {t("Top match")}
          </span>
          <h2
            className="mt-1 truncate text-[clamp(22px,2.2vw,30px)] font-medium leading-[1.1] tracking-tight text-ink"
            style={{ fontFamily: "var(--font-display, 'Fraunces')" }}
          >
            {match.meta.name}
          </h2>
          <Facts gap={6} className="mt-1.5 gap-y-1 text-[13px] text-ink-muted">
            <span className="font-medium">{match.kind === "movie" ? t("Movie") : t("Series")}</span>
            {yearTxt && <span>{yearTxt}</span>}
            {rating && (
              <span className="flex items-center gap-1.5 text-ink">
                <Star size={12} className="fill-accent text-accent" />
                {rating}
              </span>
            )}
          </Facts>
          {synopsis && (
            <p
              dir="auto"
              data-search-result-summary
              className="mt-2 line-clamp-2 max-w-[64ch] text-[13px] leading-relaxed text-ink-muted"
            >
              {synopsis}
            </p>
          )}
          <div
            data-search-result-awards
            className="pointer-events-none relative z-[2] mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 [&_button]:pointer-events-auto"
          >
            <AwardChips
              meta={match.meta}
              imdbId={match.meta.id.startsWith("tt") ? match.meta.id : null}
              limit={4}
              size="sm"
              onOpen={onClose}
            />
            {collection && (
              <button
                type="button"
                onClick={collection.onOpen}
                className="inline-flex w-fit items-center gap-1 text-[12.5px] font-semibold text-accent transition-colors hover:text-accent/80"
              >
                {t("Part of {name}", { name: collection.name })}
                <span aria-hidden>›</span>
              </button>
            )}
          </div>
        </div>

        <div
          data-search-result-action
          className="me-1 inline-flex h-10 shrink-0 items-center gap-2 self-center rounded-full bg-ink px-5 text-[13.5px] font-semibold text-canvas transition-opacity group-hover:opacity-90"
        >
          <Play size={14} className="fill-current" strokeWidth={0} />
          {t("Open")}
        </div>
      </div>
    </section>
  );
}
