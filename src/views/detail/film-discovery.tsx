import { ExtLink } from "../settings/shared";
import { useWatchedFlagIds } from "@/lib/watched-flag";
import {
  manualWatchedRawKeys,
  manualWatchedVersion,
  subscribeManualWatched,
} from "@/lib/manual-watched";
import { useMovieWatchedIds } from "@/lib/movie-watched";
import { externalWatchedIds, subscribeExternalWatched } from "@/lib/feed/external-watched";
import { useAuth } from "@/lib/auth";
import { libraryIfChanged } from "@/lib/stremio";
import { stremioMovieWatched } from "@/lib/stremio-watched";
import { useTraktRelated } from "@/lib/providers/trakt-related";
import { useEffect, useRef, useSyncExternalStore, useMemo, useState } from "react";
import { Sparkles, ArrowRight, LoaderCircle } from "lucide-react";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { activeProfileId } from "@/lib/active-profile-id";
import {
  PICK_COUNT,
  pickKey,
  type PickKind,
  discover,
  recall,
  remember,
  visiblePicks,
  plan,
  type FilmList,
} from "@/lib/film-picks";
import type { Meta } from "@/lib/cinemeta";
import { useHideAnimeMetas } from "@/lib/anime-hide";
import { DetailRecommendationRail } from "./media-rails";
import { orderByReason, type GraphReason } from "./use-graph-reasons";

const chip =
  "inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-sm font-medium hover:bg-white/20 focus-visible:ring-2 disabled:opacity-50";
export function FilmDiscovery({
  seed,
  active,
  items,
  reasons,
  imdb,
}: {
  seed: Meta;
  active: boolean;
  items: Meta[];
  reasons: Map<string, GraphReason>;
  imdb?: string | null;
}) {
  const t = useT();
  const { settings } = useSettings();
  const profile = activeProfileId();
  const [kind, setKind] = useState<PickKind>(seed.type === "series" ? "series" : "movie");
  const gemini = settings.filmProvider === "gemini";
  const model = gemini ? settings.filmGeminiModel : settings.filmModel;
  const cacheModel = gemini ? "gemini:" + model : model;
  const key = pickKey(seed, cacheModel, kind);
  const [carry, setCarry] = useState<string[]>([]);
  const [explicit, setExplicit] = useState(false);
  const [savedList, setList] = useState<FilmList | undefined>(() => recall(key));
  const [preview, setPreview] = useState<FilmList>();
  const list = preview ?? savedList;
  const [classic, setClassic] = useState(!settings.filmAuto);
  const autoStarted = useRef(false);
  const [retry, setRetry] = useState(0);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [cached, setCached] = useState(!!list);
  const [include, setInclude] = useState(!settings.filmHideWatched);
  const movieWatched = useMovieWatchedIds();
  const watchedFlags = useWatchedFlagIds();
  const external = useSyncExternalStore(subscribeExternalWatched, externalWatchedIds);
  const [remote, setRemote] = useState<string[]>([]);
  const { authKey } = useAuth();
  const sync = active && !classic && !!list && !include && settings.accountProvider !== "nuvio";
  useEffect(() => {
    let active = true;
    setRemote([]);
    if (sync && authKey)
      void libraryIfChanged(authKey)
        .then((data) => {
          if (active)
            setRemote(
              data
                .filter(
                  (row) =>
                    !row.removed &&
                    (row.type === "movie" || row.type === "series") &&
                    stremioMovieWatched(row),
                )
                .map((row) => row._id),
            );
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [authKey, sync]);
  const episodeVersion = useSyncExternalStore(subscribeManualWatched, manualWatchedVersion);
  const stremioWatched = useMemo(() => {
    const ids = new Set([...external, ...remote]);
    if (kind !== "movie" && !include)
      for (const item of manualWatchedRawKeys()) {
        const [id, season, episode] = item.split("|");
        if (id && season && episode) ids.add(id);
      }
    return ids;
  }, [external, remote, kind, include, episodeVersion]);
  const picks = visiblePicks(
    list?.picks ?? [],
    seed,
    imdb,
    include ? undefined : { movieWatched, watchedFlags, stremioWatched },
  );
  const shown = useHideAnimeMetas(picks.map((p) => p.meta));
  const ai = !classic && !!list && shown.length > 0;
  const backup = settings.filmBackup ? settings.aiSearchKey : "";
  const fallback = classic || (!ai && !busy && (!!notice || !!savedList));
  const related = useTraktRelated(
    active && fallback ? (/^tt\d+$/.test(seed.id) ? seed.id : (imdb ?? null)) : null,
    seed.type === "series" ? "show" : "movie",
  );
  const classicItems = useHideAnimeMetas(related.length ? orderByReason(related, reasons) : items);
  useEffect(() => {
    if (
      !active ||
      (!settings.filmAuto && !explicit) ||
      autoStarted.current ||
      savedList ||
      busy ||
      classic ||
      !seed.name?.trim()
    )
      return;
    // Skip transient detail pages and wait for a previous movie's native request to finish.
    const timer = window.setTimeout(
      () => {
        if (profile !== activeProfileId() || autoStarted.current) return;
        void run("", false, true);
      },
      retry ? 800 : 150,
    );
    return () => window.clearTimeout(timer);
  }, [active, settings.filmAuto, savedList, busy, classic, seed.name, retry, kind, explicit]);
  function choose(next: PickKind) {
    if (next === kind && !classic && !notice) return;
    const cachedList = recall(pickKey(seed, cacheModel, next));
    setCarry(cachedList?.filters ?? list?.filters ?? carry);
    setKind(next);
    setExplicit(true);
    setList(cachedList);
    setPreview(undefined);
    setClassic(false);
    setNotice("");
    setCached(!!cachedList);
    setRetry(0);
    autoStarted.current = false;
  }
  async function run(refinement = "", more = false, automatic = false) {
    if (busy) return;
    autoStarted.current = true;
    if (!savedList) setClassic(false);
    const filters = [...(list?.filters ?? carry), ...(refinement ? [refinement] : [])].slice(-6);
    const omit = more
      ? [...(list?.omitted ?? []), ...(list?.picks.map((p) => p.meta.name) ?? [])].slice(-48)
      : (list?.omitted ?? []);
    setBusy(true);
    setNotice("");
    try {
      const next = await discover(
        seed,
        filters,
        omit,
        model,
        backup,
        settings.tmdbKey,
        (partial) => {
          if (profile !== activeProfileId() || !visiblePicks(partial.picks, seed, imdb).length)
            return;
          setPreview(partial);
          setClassic(false);
        },
        kind,
        automatic && !explicit,
        settings.filmProvider,
      );
      if (profile !== activeProfileId()) return;
      if (!visiblePicks(next.picks, seed, imdb).length) {
        setNotice(t("No new matches. Try a different refinement."));
        return;
      }
      setList(next);
      remember(key, next);
      setCached(false);
      setClassic(false);
      if (refinement) setInput("");
    } catch (e) {
      if (automatic && e === "busy" && retry < 75) {
        autoStarted.current = false;
        setRetry(retry + 1);
        return;
      }
      if (gemini && String(e) !== "Error: matches") {
        setNotice(
          e === "gemini-missing" || e === "gemini-key"
            ? t("Check your Gemini API key in Settings → AI search.")
            : e === "limit"
              ? t("Gemini quota reached. Check usage or enable free backup.")
              : t("Gemini picks unavailable. Check your model and API key in AI search settings."),
        );
        return;
      }
      setNotice(
        e === "signin" || e === "permission"
          ? t("Connect your ChatGPT plan in Settings → AI search.")
          : e === "limit"
            ? t("ChatGPT limit reached. Check usage or enable free backup.")
            : String(e) === "Error: model"
              ? t("Choose an available ChatGPT model in AI search settings.")
              : e === "busy"
                ? t("Another ChatGPT request is in progress.")
                : String(e) === "Error: matches"
                  ? t("No verified titles found. Try a broader request.")
                  : t(
                      "AI picks unavailable. Check ChatGPT and your free backup key in AI search settings.",
                    ),
      );
    } finally {
      setPreview(undefined);
      setBusy(false);
    }
  }
  const controls = (
    <div className="mt-2 flex min-w-0 flex-col gap-2">
      <div
        role="group"
        aria-label={t("Recommendation type")}
        className="flex w-fit gap-1 rounded-full bg-black/20 p-1"
      >
        {(["movie", "series", "both"] as const).map((value) => (
          <button
            key={value}
            type="button"
            disabled={busy}
            aria-pressed={!classic && value === kind}
            className={
              "rounded-full px-4 py-1.5 text-sm font-medium focus-visible:ring-2 " +
              (!classic && kind === value ? "bg-accent-soft text-accent" : "hover:bg-white/10")
            }
            onClick={() => choose(value)}
          >
            {value === "movie" ? t("Movies") : value === "series" ? t("Series") : t("Both")}
          </button>
        ))}
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) void run(input.trim());
        }}
      >
        <button
          type="button"
          className={chip + (ai ? " text-accent" : "")}
          disabled={busy}
          onClick={() => {
            if (list) {
              setClassic(false);
              setNotice("");
            } else void run();
          }}
        >
          {busy ? <LoaderCircle size={15} className="animate-spin" /> : <Sparkles size={15} />}
          {busy ? t("Finding picks…") : t("AI picks")}
        </button>
        {(list || settings.filmAuto) && (
          <button
            type="button"
            disabled={busy}
            className={chip + (fallback ? " text-accent" : "")}
            onClick={() => {
              setClassic(true);
              setNotice("");
            }}
          >
            {t("Classic")}
          </button>
        )}
        <button
          type="button"
          className={chip}
          disabled={busy}
          onClick={() => void run("Match the mood and atmosphere, even across genres.")}
        >
          {t("Similar mood")}
        </button>
        <button
          type="button"
          className={chip}
          disabled={busy}
          onClick={() =>
            void run(
              kind === "series"
                ? "Find overlooked, lesser-known series."
                : kind === "both"
                  ? "Find overlooked, lesser-known titles."
                  : "Find overlooked, lesser-known films.",
            )
          }
        >
          {t("Hidden gems")}
        </button>
        <div className="flex min-w-56 flex-1 items-center rounded-full border border-white/15 bg-black/20 ps-4 focus-within:border-accent">
          <input
            type="search"
            value={input}
            maxLength={240}
            onChange={(e) => setInput(e.target.value)}
            aria-label={t("Refine recommendations")}
            placeholder={t("Try “darker, with a slower build”")}
            className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none"
          />
          <button
            className="rounded-full p-2 text-accent disabled:opacity-40"
            disabled={busy || !input.trim()}
            aria-label={t("Apply refinement")}
          >
            <ArrowRight size={16} />
          </button>
        </div>
        {list && (
          <>
            <button
              type="button"
              disabled={busy}
              className={chip}
              onClick={() => void run("", true)}
            >
              {t("More picks")}
            </button>
            <button
              type="button"
              disabled={busy}
              className="px-2 text-sm opacity-80"
              onClick={() => {
                autoStarted.current = false;
                setRetry(0);
                setCarry([]);
                setExplicit(false);
                setList(undefined);
                setInput("");
                setNotice("");
                setClassic(!settings.filmAuto);
                remember(key);
              }}
            >
              {t("Reset")}
            </button>
          </>
        )}
      </form>
      {list && list.filters.length > 0 && (
        <div className="flex flex-wrap gap-2 text-sm opacity-80">{list.filters.join(" · ")}</div>
      )}
      <div role="status" className="flex flex-wrap items-center gap-2 text-xs opacity-80">
        <label className="flex cursor-pointer items-center gap-1.5 pe-2">
          <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
          {t("Include watched")}
        </label>
        {notice ||
          (classic
            ? t("Classic recommendations")
            : !classic && list && !shown.length
              ? t("No visible picks. Include watched titles or try more picks.")
              : ai && list
                ? [
                    preview
                      ? t("{n} of {total} found", { n: shown.length, total: PICK_COUNT })
                      : cached
                        ? t("Saved")
                        : null,
                    list.fallback === "limit"
                      ? gemini
                        ? t("Gemini quota reached · Free backup")
                        : t("ChatGPT limit reached · Free backup")
                      : list.fallback
                        ? t("Free backup")
                        : null,
                    list.source,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : (gemini
                    ? t("AI picks use your Gemini API key.")
                    : t("AI picks use your ChatGPT plan.")) +
                  (backup ? t(" Free backup via OpenRouter.") : ""))}
        {gemini ? (
          <ExtLink href="https://aistudio.google.com/usage">{t("Manage usage")}</ExtLink>
        ) : (
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => void plan("usage").catch(() => setNotice(t("Could not open browser.")))}
          >
            {t("Manage usage")}
          </button>
        )}
      </div>
    </div>
  );
  return (
    <DetailRecommendationRail
      title={t("More Like This")}
      controls={controls}
      scrollKey={"meta:" + seed.id + (ai ? ":picks:" + kind : ":more")}
      items={ai ? shown : fallback ? classicItems : []}
      reasons={
        ai
          ? new Map(
              picks.map(({ meta, why, tag }) => [
                meta.id,
                {
                  label:
                    kind === "both"
                      ? (meta.type === "series" ? t("Series") : t("Movie")) + " · " + tag
                      : tag,
                  detail: why,
                  rank: 1,
                },
              ]),
            )
          : reasons
      }
    />
  );
}
