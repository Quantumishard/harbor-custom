import { enqueueArtwork } from "@/lib/scene/artwork-queue";
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  needsImdbForPoster,
  needsTmdbForPoster,
  rpdbBackdrop,
  rpdbPoster,
} from "@/lib/providers/rpdb";
import { useTitlePoster } from "@/lib/title-poster";
import {
  tmdbIdFromImdb,
  tmdbImdbId,
  useTmdbIdFromImdb,
  useTmdbImdbId,
} from "@/lib/providers/tmdb/tmdb-imdb-resolve";
import { isTvBuild } from "@/lib/platform";
import { useSettings } from "@/lib/settings";
import { firstPosterTransform, posterTransformEnabled } from "@/lib/metadata-sources";
import { externalToKitsu, kitsuToImdb, kitsuToTvdb } from "@/lib/providers/anime-mapping";
import { simklAnimeArtworkIds } from "@/lib/simkl/anime-artwork-ids";
import { tmdbLocalizedPoster } from "@/lib/providers/tmdb/tmdb-images";
import {
  nativePosterThumbnailWidth,
  posterThumbnailWidth,
  qualityMultiplier,
  sizeImageUrl,
} from "@/lib/img-size";
import { shouldLocalizePosters } from "@/lib/providers/tmdb/tmdb-image-lang";
import { answeredFile, forgetAnsweredFile, useProxiedImageSrc } from "@/lib/remote-image-proxy";
import { observeResize, observeWithin } from "@/lib/visibility";
import { noteProbe, recordRenderCause } from "@/lib/render-cause";
import { resolveRowScrollRoot, ScrollRootContext } from "./row";

type Ratio = "portrait" | "landscape" | "wide" | "square";

// URLs whose image has already decoded at least once this session. A virtualized
// grid remounts cards while scrolling (and when leaving/returning from another
// view), which would otherwise re-flash the shimmer while the image decodes
// again. The bytes are already in the HTTP cache, so reveal those posters on the
// first paint instead.
const decodedPosters = new Set<string>();
const DECODED_POSTER_CAP = 20000;
function rememberDecoded(url: string) {
  if (decodedPosters.size >= DECODED_POSTER_CAP) decodedPosters.clear();
  decodedPosters.add(url);
}

export function useLocalizedPoster(metaId: string): {
  url: string | undefined;
  localizing: boolean;
} {
  const { settings } = useSettings();
  const [url, setUrl] = useState<string | undefined>(undefined);
  const [localizing, setLocalizing] = useState<boolean>(() => {
    const canResolve = metaId.startsWith("tmdb:") || metaId.startsWith("tt");
    return !!settings.tmdbKey && canResolve && shouldLocalizePosters();
  });
  useEffect(() => {
    setUrl(undefined);
    const canResolve = metaId.startsWith("tmdb:") || metaId.startsWith("tt");
    const active = !!settings.tmdbKey && canResolve && shouldLocalizePosters();
    setLocalizing(active);
    if (!active) return;
    let alive = true;
    void (async () => {
      const tmdbId = metaId.startsWith("tmdb:")
        ? metaId
        : await tmdbIdFromImdb(settings.tmdbKey, metaId);
      if (!alive) return;
      if (!tmdbId) {
        setLocalizing(false);
        return;
      }
      const localized = await tmdbLocalizedPoster(settings.tmdbKey, tmdbId);
      if (!alive) return;
      if (localized) setUrl(localized);
      setLocalizing(false);
    })();
    return () => {
      alive = false;
    };
  }, [metaId, settings.tmdbKey, settings.tmdbLanguage, settings.tmdbImageLangs]);
  return { url, localizing };
}

export function useRpdbAltId(
  rpdbKey: string,
  metaId: string,
  type?: "movie" | "series",
): { altId: string | undefined; pending: boolean } {
  const { settings } = useSettings();
  const chain = settings.metadataSources?.poster?.length
    ? settings.metadataSources.poster
    : ["rpdb", "posterService"];
  const transform = firstPosterTransform(chain, settings);
  const transformBase = transform?.id === "posterService" ? settings.posterBaseUrl : "";
  const wantImdb = needsImdbForPoster(rpdbKey, metaId, transformBase);
  const wantTmdb = needsTmdbForPoster(rpdbKey, metaId, transformBase);
  const imdb = useTmdbImdbId(wantImdb ? metaId : undefined);
  const tmdb = useTmdbIdFromImdb(wantTmdb ? metaId : undefined);
  useEffect(() => {
    if (wantImdb && settings.tmdbKey) void tmdbImdbId(settings.tmdbKey, metaId);
    if (wantTmdb && settings.tmdbKey) void tmdbIdFromImdb(settings.tmdbKey, metaId, type);
  }, [wantImdb, wantTmdb, settings.tmdbKey, metaId, type]);
  const pending =
    !!settings.tmdbKey && ((wantImdb && imdb === undefined) || (wantTmdb && tmdb === undefined));
  let altId: string | undefined;
  if (wantImdb && typeof imdb === "string" && imdb.startsWith("tt")) altId = imdb;
  else if (wantTmdb && typeof tmdb === "string") altId = tmdb;
  return { altId, pending };
}

function useAnimeRpdbIds(
  rpdbKey: string,
  metaId: string,
): { animeImdb?: string; animeTvdb?: string; animeTmdb?: string } {
  const { settings } = useSettings();
  const [animeImdb, setAnimeImdb] = useState<string>();
  const [animeTvdb, setAnimeTvdb] = useState<string>();
  const isAnime = /^(kitsu|mal|anilist|anidb|simkl):/.test(metaId);
  useEffect(() => {
    setAnimeImdb(undefined);
    setAnimeTvdb(undefined);
  }, [metaId]);
  useEffect(() => {
    if (!isAnime || (!rpdbKey && !settings.posterBaseUrl)) return;
    const m = metaId.match(/^(kitsu|mal|anilist|anidb|simkl):(\d+)/);
    if (!m) return;
    const source = m[1];
    const idNum = Number(m[2]);
    if (!Number.isFinite(idNum)) return;
    let cancelled = false;
    (async () => {
      let kitsuId: number | null = source === "kitsu" ? idNum : null;
      let directImdb: string | undefined;
      let directTvdb: number | undefined;
      if (source === "simkl") {
        const ids = await simklAnimeArtworkIds(idNum);
        if (cancelled) return;
        directImdb = ids.imdb;
        directTvdb = ids.tvdb;
        if (kitsuId == null) {
          if (ids.kitsu) kitsuId = ids.kitsu;
          else if (ids.mal)
            kitsuId = await externalToKitsu("myanimelist", ids.mal).catch(() => null);
          else if (ids.anidb) kitsuId = await externalToKitsu("anidb", ids.anidb).catch(() => null);
        }
      } else if (kitsuId == null) {
        const armSource = source === "mal" ? "myanimelist" : source;
        kitsuId = await externalToKitsu(armSource, idNum).catch(() => null);
      }
      if (cancelled) return;
      if (directImdb) setAnimeImdb(directImdb);
      if (directTvdb) setAnimeTvdb(String(directTvdb));
      if (kitsuId == null) return;
      const [tt, tv] = await Promise.all([
        kitsuToImdb(kitsuId).catch(() => null),
        kitsuToTvdb(kitsuId).catch(() => null),
      ]);
      if (cancelled) return;
      if (tt && !directImdb) setAnimeImdb(tt);
      if (tv && !directTvdb) setAnimeTvdb(String(tv));
    })();
    return () => {
      cancelled = true;
    };
  }, [metaId, isAnime, rpdbKey, settings.posterBaseUrl]);
  const animeTmdb = useTmdbIdFromImdb(animeImdb) ?? undefined;
  return { animeImdb, animeTvdb, animeTmdb };
}

export function usePosterChain(
  rpdbKey: string,
  metaId: string,
  metaPoster?: string,
  type?: "movie" | "series",
) {
  const { settings } = useSettings();
  const transformPoster = posterTransformEnabled(settings);
  const transformChain = settings.metadataSources?.poster?.length
    ? settings.metadataSources.poster
    : ["rpdb", "posterService"];
  const transform = firstPosterTransform(transformChain, settings);
  const transformBase = transform?.id === "posterService" ? settings.posterBaseUrl : "";
  const { altId, pending } = useRpdbAltId(rpdbKey, metaId, type);
  const { animeImdb, animeTvdb, animeTmdb } = useAnimeRpdbIds(rpdbKey, metaId);
  const { url: localized, localizing } = useLocalizedPoster(metaId);
  const pinned = useTitlePoster(metaId);
  const { candidates, defaults } = useMemo(() => {
    if (pending && !pinned) return { candidates: [], defaults: [] };
    const base = localized ?? metaPoster;
    const out: string[] = [];
    const seen = new Set<string>();
    // While the localized poster is being resolved, hold the artwork instead of flashing the
    // original-language (e.g. Japanese) search poster, which then swaps to English once resolved.
    const fallbacks = localizing
      ? []
      : [
          transformPoster && animeImdb
            ? rpdbPoster(rpdbKey, animeImdb, base, animeTmdb, transformBase, type)
            : undefined,
          transformPoster && animeTvdb
            ? rpdbPoster(rpdbKey, `tvdb:${animeTvdb}`, base, undefined, transformBase, type)
            : undefined,
          transformPoster
            ? rpdbPoster(rpdbKey, metaId, base, altId, transformBase, type)
            : undefined,
          localized,
          metaPoster,
        ];
    for (const u of [pinned, ...fallbacks]) {
      if (u && !seen.has(u)) {
        seen.add(u);
        out.push(u);
      }
    }
    return { candidates: out, defaults: fallbacks.filter((u): u is string => !!u) };
  }, [
    rpdbKey,
    settings.posterBaseUrl,
    transformBase,
    type,
    metaId,
    altId,
    metaPoster,
    animeImdb,
    animeTvdb,
    animeTmdb,
    localized,
    localizing,
    pending,
    pinned,
    transformPoster,
  ]);
  const sig = candidates.join("|");
  const backdrop = useMemo(() => {
    if (pending || !transformPoster) return undefined;
    return (
      (animeImdb
        ? rpdbBackdrop(rpdbKey, animeImdb, undefined, animeTmdb, transformBase, type)
        : undefined) ??
      (animeTvdb
        ? rpdbBackdrop(rpdbKey, `tvdb:${animeTvdb}`, undefined, undefined, transformBase, type)
        : undefined) ??
      rpdbBackdrop(rpdbKey, metaId, undefined, altId, transformBase, type)
    );
  }, [
    rpdbKey,
    settings.posterBaseUrl,
    transformBase,
    type,
    metaId,
    altId,
    animeImdb,
    animeTvdb,
    animeTmdb,
    pending,
    transformPoster,
  ]);
  const failedRef = useRef<Set<string>>(new Set());
  const sigRef = useRef(sig);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  if (sigRef.current !== sig) {
    sigRef.current = sig;
    failedRef.current = new Set();
  }
  const src = candidates.find((u) => !failedRef.current.has(u));
  const onError = useCallback(() => {
    if (src && !failedRef.current.has(src)) {
      failedRef.current.add(src);
      bump();
    }
  }, [src]);
  return {
    src,
    // The poster without a pin, which can be the pinned one itself.
    defaultSrc: defaults.find((url) => !failedRef.current.has(url)),
    onError,
    backdrop,
  };
}

// Height is reserved with an in-flow padding spacer (see render below) instead of
// relying solely on CSS `aspect-ratio`. Older WebView2/Chromium engines (≲124, e.g.
// the 123.x runtime shipped on debloated Windows builds) fail to size `aspect-ratio`
// grid items, collapsing every poster card to 0px height so artwork never shows.
// The padding-top hack works identically on every engine.
// https://github.com/harborstremio/harbor/issues/403
const ASPECT_PAD: Record<Ratio, string> = {
  portrait: "150%", // 3 / 2
  landscape: "56.25%", // 9 / 16
  wide: "43.75%", // 7 / 16
  square: "100%",
};

const RATIO_AR: Record<Ratio, number> = {
  portrait: 2 / 3,
  landscape: 16 / 9,
  wide: 16 / 7,
  square: 1,
};

// Capped at 2. An Android TV WebView reports devicePixelRatio 4 because it is
// describing the 4K panel, while the window it rasterises is 1920x1080, so the
// raw value asks for a bucket twice as wide and four times the pixels.
function imageWidthFor(cssWidth: number, qMult: number): number {
  // LG renders its 4K panel through a 1080p app canvas. Keep the
  // user's quality multiplier, including the original-size option.
  const limit = isTvBuild() ? 1.25 : 2;
  return Math.ceil(cssWidth * Math.min(limit, window.devicePixelRatio || 1) * qMult);
}

function PosterBody({
  src,
  seed,
  fallbackTitle,
  ratio = "portrait",
  className = "",
  children,
  onError,
  lazy = false,
  preferDirect = false,
  fallbacks,
  cardWidth,
  episodeNumber,
  paceArtwork = false,
}: {
  src?: string;
  seed: string;
  fallbackTitle?: string;
  lowResImdb?: string;
  ratio?: Ratio;
  className?: string;
  children?: React.ReactNode;
  onError?: () => void;
  lazy?: boolean | "release";
  /** For public browse-grid covers, try HTTPS img loading before the native proxy. */
  preferDirect?: boolean;
  fallbacks?: Array<string | null | undefined>;
  /** Width of the card when the row it is in shows it. The image then waits for no observer. */
  cardWidth?: number;
  /** For an episode's still: a theme can show the number when there is no picture. */
  episodeNumber?: number;
  paceArtwork?: boolean;
}) {
  const { settings } = useSettings();
  const renderCauseRef = useRef<{
    key: string;
    children: unknown;
    onError: unknown;
    fallbacks: unknown;
  } | null>(null);
  const propKey = `${src ?? ""}|${seed}|${ratio}|${className}|${String(lazy)}|${preferDirect}`;
  const prevRender = renderCauseRef.current;
  const propCause = !prevRender
    ? "mount"
    : prevRender.key !== propKey
      ? "props"
      : prevRender.children !== children
        ? "children"
        : prevRender.onError !== onError
          ? "onError"
          : prevRender.fallbacks !== fallbacks
            ? "fallbacks"
            : undefined;
  renderCauseRef.current = { key: propKey, children, onError, fallbacks };
  const effect = settings.posterEffect;
  const pageScrollRoot = useContext(ScrollRootContext);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // A row tells its width only to a card it is about to show, and while the browser skips the row no
  // observer reports.
  const startEnabled = !lazy || cardWidth !== undefined;
  const [imageEnabled, setImageEnabled] = useState(startEnabled);
  const imageEnabledRef = useRef(startEnabled);
  const qMult = qualityMultiplier(settings.posterQuality);
  const [targetPx, setTargetPx] = useState(() => imageWidthFor(cardWidth ?? 0, qMult));
  const targetPxRef = useRef(targetPx);
  const measuredPxRef = useRef(0);
  const rawCandidates = [src, ...(fallbacks ?? [])].filter((u): u is string => !!u);
  const rawCandidatesRef = useRef(rawCandidates);
  rawCandidatesRef.current = rawCandidates;
  // Wake lazy images once, and pause the shimmer outside the artwork loading range.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || (isTvBuild() && imageEnabledRef.current)) return;
    return observeWithin(
      el,
      "360px",
      (entry) => {
        const near = entry.isIntersecting;
        // A loaded image already hides its shimmer. Avoid invalidating
        // the entire card for every boundary crossing after that.
        if (near || !el.hasAttribute("data-loaded")) el.toggleAttribute("data-idle", !near);
        if (!near || imageEnabledRef.current) return;
        imageEnabledRef.current = true;
        setImageEnabled(true);
      },
      resolveRowScrollRoot(pageScrollRoot, el),
    );
  }, [pageScrollRoot]);
  useEffect(() => {
    if (qMult === 0) return;
    const el = rootRef.current;
    if (!el) return;
    return observeResize(el, (box) => {
      if (box.width <= 0) return;
      const need = Math.max(box.width, box.height * RATIO_AR[ratio]);
      const t = imageWidthFor(need, qMult);
      measuredPxRef.current = t;
      const prev = targetPxRef.current;
      if (t <= prev) return;
      // During expansion, only update when the requested CDN URL or native thumbnail changes.
      if (
        prev > 0 &&
        posterThumbnailWidth(prev) === posterThumbnailWidth(t) &&
        rawCandidatesRef.current.every((url) => sizeImageUrl(url, prev) === sizeImageUrl(url, t))
      )
        return;
      targetPxRef.current = t;
      setTargetPx(t);
    });
  }, [qMult, ratio]);
  const rawSig = rawCandidates.join("|");
  useEffect(() => {
    // A non-resizable provider can be replaced by a CDN URL without any box resize.
    // Reuse the latest measurement rather than keeping the old provider's size rung.
    const measured = measuredPxRef.current;
    if (qMult === 0 || measured <= targetPxRef.current) return;
    targetPxRef.current = measured;
    setTargetPx(measured);
  }, [rawSig, qMult]);
  const candidates =
    qMult === 0 || targetPx <= 0
      ? rawCandidates
      : rawCandidates.map((u) => sizeImageUrl(u, targetPx));
  const sig = candidates.join("|");
  const [idx, setIdx] = useState(0);
  const candidatesRef = useRef(candidates);
  candidatesRef.current = candidates;
  const [displayed, setDisplayed] = useState<string | undefined>(undefined);
  const displayedRef = useRef(displayed);
  displayedRef.current = displayed;
  const [retry, setRetry] = useState(0);
  const [nativeRetryUrl, setNativeRetryUrl] = useState<string | undefined>();
  const failedRef = useRef<Set<string>>(new Set());
  const firedRef = useRef(false);
  const failBurstRef = useRef<{ t: number; n: number }>({ t: 0, n: 0 });
  const shownRef = useRef<string | undefined>(undefined);
  const priorSeed = useRef(seed);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // The reveal is CSS-driven (`.harbor-poster[data-loaded]` in index.css), so a poster that loads
  // costs no React render — it did two per image before, and a grid of a few hundred was the
  // single largest render source the profiler found. `displayed` survives only as the crossfade
  // base shown underneath a fallback candidate.
  const markLoaded = useCallback((url: string | undefined) => {
    if (!url) return;
    rememberDecoded(url);
    shownRef.current = url;
    const root = rootRef.current;
    if (root && !root.hasAttribute("data-loaded")) root.setAttribute("data-loaded", "1");
  }, []);

  useEffect(() => {
    // `idx`/`retry` bail when already at rest, so a sizing change costs no render here.
    noteProbe("poster:sig-effect");
    setIdx(0);
    setRetry(0);
    failedRef.current = new Set();
    firedRef.current = false;
    const shown = shownRef.current;
    const next = candidatesRef.current[0];
    // Cached images can load before this effect runs. Do not hide that same image
    // or create a redundant crossfade base that then needs a second cleanup render.
    const recycled = priorSeed.current !== seed && paceArtwork && isTvBuild();
    priorSeed.current = seed;
    if (recycled && shown !== next) {
      // The previous cover belongs to another book. Never show that
      // cover under the new title while the artwork queue catches up.
      rootRef.current?.removeAttribute("data-loaded");
      shownRef.current = undefined;
      if (displayedRef.current) setDisplayed(undefined);
    } else if (shown !== next) {
      rootRef.current?.removeAttribute("data-loaded");
      if (shown && displayedRef.current !== shown) setDisplayed(shown);
    } else if (displayedRef.current) {
      setDisplayed(undefined);
    }
  }, [sig, seed, paceArtwork]);

  // `lazy="release"` used to unmount the `<img>` once a poster sat more than 2400px away for 1.5s.
  // The image stays mounted once loaded. Catalog rows can release the entire card when far away.

  let cursor = idx;
  while (cursor < candidates.length && failedRef.current.has(candidates[cursor])) cursor++;
  const current: string | undefined = candidates[cursor];
  const exhausted = cursor >= candidates.length;
  const posterWidth = qMult > 0 && targetPx > 0 ? posterThumbnailWidth(targetPx) : 0;
  const thumbWidthPx = nativePosterThumbnailWidth(current, posterWidth);
  const displayedThumbWidth = nativePosterThumbnailWidth(displayed, posterWidth);
  // Remote plain-HTTP images (e.g. a Suwayomi server on a VPS) are mixed-content
  // blocked by the WebView; resolve them to a same-origin blob URL.
  const canLoad = imageEnabled && (qMult === 0 || targetPx > 0);
  const proxiedSrc = useProxiedImageSrc(current, {
    forceProxy:
      /^https?:\/\//.test(current ?? "") &&
      (!preferDirect || nativeRetryUrl === current || !current?.startsWith("https://")),
    persistent: true,
    enabled: canLoad,
    thumbWidthPx,
    originalSize: thumbWidthPx === undefined,
  });
  // Rows and views take cards out of the page and build them again all the time. A picture that was
  // shown before is there on the first paint. The cache is asked all the same, and its answer wins.
  const [, reportStaleFile] = useReducer((n: number) => n + 1, 0);
  const currentSrc =
    proxiedSrc ?? (canLoad && current ? answeredFile(current, thumbWidthPx) : undefined);
  const displayedSrc = useProxiedImageSrc(displayed, {
    forceProxy:
      /^https?:\/\//.test(displayed ?? "") &&
      (!preferDirect || nativeRetryUrl === displayed || !displayed?.startsWith("https://")),
    persistent: true,
    enabled: imageEnabled && displayed !== current,
    thumbWidthPx: displayedThumbWidth,
    originalSize: displayedThumbWidth === undefined,
  });
  const stateCauseRef = useRef<{
    targetPx: number;
    idx: number;
    displayed: string | undefined;
    retry: number;
    currentSrc: string | undefined;
    displayedSrc: string | undefined;
    settings: unknown;
  } | null>(null);
  const previousState = stateCauseRef.current;
  const stateChanges: string[] = [];
  if (previousState) {
    if (previousState.targetPx !== targetPx) stateChanges.push("size");
    if (previousState.idx !== idx) stateChanges.push("fallback");
    if (previousState.displayed !== displayed) stateChanges.push("crossfade");
    if (previousState.retry !== retry) stateChanges.push("retry");
    if (previousState.currentSrc !== currentSrc || previousState.displayedSrc !== displayedSrc)
      stateChanges.push("proxy");
    if (previousState.settings !== settings) stateChanges.push("settings");
  }
  recordRenderCause(
    "poster",
    propCause ?? (stateChanges.length ? stateChanges.join("+") : "unchanged-inputs"),
  );
  stateCauseRef.current = { targetPx, idx, displayed, retry, currentSrc, displayedSrc, settings };
  const renderAttemptRef = useRef(0);
  const committedAttemptRef = useRef(0);
  renderAttemptRef.current += 1;
  useLayoutEffect(() => {
    // Strict Mode replays mount effects; count a committed render only once.
    if (committedAttemptRef.current === renderAttemptRef.current) return;
    committedAttemptRef.current = renderAttemptRef.current;
    noteProbe("poster:committed-render");
  });

  useEffect(() => {
    if (exhausted && !firedRef.current) {
      firedRef.current = true;
      onErrorRef.current?.();
    }
  }, [exhausted]);

  useEffect(() => {
    if (!exhausted) return;
    const retryNow = () => {
      failedRef.current = new Set();
      firedRef.current = false;
      // A retry resets the candidate and bumps `retry`: two more state updates per step, up to
      // four steps with backoff.
      noteProbe("poster:retry");
      setIdx(0);
      setRetry((r) => r + 1);
    };
    window.addEventListener("online", retryNow);
    const timer = retry < 4 ? window.setTimeout(retryNow, 1200 * 2 ** retry) : undefined;
    return () => {
      window.removeEventListener("online", retryNow);
      if (timer) window.clearTimeout(timer);
    };
  }, [exhausted, retry]);

  const fail = useCallback((url: string) => {
    const now = Date.now();
    const b = failBurstRef.current;
    if (now - b.t > 1000) {
      b.t = now;
      b.n = 0;
    }
    if (++b.n > 24) return;
    if (failedRef.current.has(url)) return;
    failedRef.current.add(url);
    // Two state updates per failing URL (`setDisplayed` + `setIdx`), which is what the profiler
    // sees as the `state` render cause.
    noteProbe("poster:fail");
    rootRef.current?.removeAttribute("data-loaded");
    // An early-revealed candidate may now fail; drop it so the plate/shimmer and
    // the next candidate take over instead of pinning a broken image.
    setDisplayed((d) => (d === url ? undefined : d));
    setIdx((i) => i + 1);
  }, []);
  const currentRef = useRef(current);
  currentRef.current = current;
  const imgElRef = useRef<HTMLImageElement | null>(null);
  const queuedSrc = paceArtwork && isTvBuild() ? currentSrc : undefined;
  const handleImgRef = useCallback(
    (el: HTMLImageElement | null) => {
      imgElRef.current = el;
      if (!el) return;
      if (queuedSrc) {
        // Rebind the existing image in a virtual cell. Clear the previous
        // request synchronously, before a paced replacement can wait a frame.
        if (el.hasAttribute("src")) el.removeAttribute("src");
        const cancel = enqueueArtwork(el, queuedSrc);
        return () => {
          cancel();
          imgElRef.current = null;
        };
      }
      if (el.complete) {
        // complete=true with no decoded pixels can mean a deferred or
        // not-yet-started load. Only the img onError event is a failure.
        if (el.naturalWidth > 0) markLoaded(currentRef.current);
        return;
      }
    },
    [fail, markLoaded, queuedSrc],
  );
  useEffect(() => {
    if (!displayed) return;
    const el = imgElRef.current;
    if (!el) return;
    let timer: number | undefined;
    const releaseBase = () => {
      // Keep the old bitmap only through the 300ms reveal. Retaining it indefinitely
      // doubles the decoded artwork for posters that changed size or provider.
      timer = window.setTimeout(() => {
        if (displayedRef.current === displayed) setDisplayed(undefined);
      }, 350);
    };
    if (el.complete && el.naturalWidth > 0) releaseBase();
    else el.addEventListener("load", releaseBase, { once: true });
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      el.removeEventListener("load", releaseBase);
    };
  }, [displayed, current, currentSrc]);
  useEffect(() => {
    if (!current) return;
    const el = imgElRef.current;
    if (el && el.complete && el.naturalWidth > 0) markLoaded(current);
  }, [current, sig, markLoaded]);
  // Poster already decoded earlier this session (remounted while scrolling or on
  // returning from another view): reveal it now instead of waiting for decode,
  // which would flash the shimmer even though the bytes are cached.
  useLayoutEffect(() => {
    if (exhausted) return;
    // A decoded URL only skips the wait when this mount already has the blob
    // src; otherwise the proxy is still loading and there is nothing to show yet.
    if (current && currentSrc && decodedPosters.has(current)) {
      shownRef.current = current;
      rootRef.current?.setAttribute("data-loaded", "1");
    }
  }, [current, currentSrc, exhausted]);
  const showShimmer = !exhausted;
  const showPlate = exhausted;
  const hue = hash(seed) % 360;

  return (
    <div
      ref={rootRef}
      data-poster-effect={effect}
      data-missing-episode={showPlate ? episodeNumber : undefined}
      className={`harbor-poster your-card relative w-full overflow-hidden rounded-[var(--poster-radius,12px)] ${className}`}
      style={showPlate ? { background: gradient(hue) } : undefined}
    >
      <div aria-hidden style={{ paddingTop: ASPECT_PAD[ratio] }} />
      {showShimmer && <span aria-hidden className="harbor-shimmer absolute inset-0" />}
      {showPlate && !displayed && fallbackTitle && isTvBuild() && (
        <span
          aria-hidden
          className="absolute inset-0 flex items-center justify-center overflow-hidden px-3 text-center text-sm font-semibold leading-tight text-white"
        >
          <span className="line-clamp-4 break-words">{fallbackTitle}</span>
        </span>
      )}
      {displayed && displayed !== current && displayedSrc && (
        <img
          src={displayedSrc}
          alt=""
          aria-hidden
          draggable={false}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {current && currentSrc && (qMult === 0 || targetPx > 0) && (
        <img
          key={queuedSrc ? "paced" : current}
          ref={handleImgRef}
          src={queuedSrc ? undefined : currentSrc}
          alt=""
          draggable={false}
          decoding="async"
          // Rows already gate mounting ahead of the viewport; browser lazy loading
          // would postpone that prefetch until the user is almost on top of the card.
          loading="eager"
          onLoad={(event) => {
            if (!queuedSrc || event.currentTarget.getAttribute("src") === queuedSrc)
              markLoaded(current);
          }}
          onError={(event) => {
            if (queuedSrc && event.currentTarget.getAttribute("src") !== queuedSrc) return;
            if (proxiedSrc === undefined) {
              // The file from before is gone. Wait for the cache, as on a first visit.
              forgetAnsweredFile(current, thumbWidthPx);
              rootRef.current?.removeAttribute("data-loaded");
              reportStaleFile();
            } else if (
              preferDirect &&
              current.startsWith("https://") &&
              currentSrc === current &&
              nativeRetryUrl !== current
            ) {
              // Retry a rejected public HTTPS cover through native HTTP before showing a plate.
              rootRef.current?.removeAttribute("data-loaded");
              setNativeRetryUrl(current);
            } else fail(current);
          }}
          className="harbor-poster-img absolute inset-0 h-full w-full object-cover"
        />
      )}
      {children}
    </div>
  );
}

// Every arrow press on the Big Picture taste grid re-ran 40 Poster bodies for
// props whose values had not changed, and a MutationObserver recorded no DOM
// change from any of them. Call sites that pass children or onError inline will
// still re-render; those are fresh objects every time by construction.
export const Poster = memo(PosterBody);

export function posterPlate(seed: string): string {
  return gradient(hash(seed) % 360);
}

function gradient(hue: number) {
  const a = hue;
  const b = (hue + 140) % 360;
  const c = (hue + 60) % 360;
  // Dynamic OKLCH values cannot be lowered by the webOS CSS build.
  if (isTvBuild() && !window.CSS?.supports("color", "oklch(0.5 0 0)")) {
    return `radial-gradient(ellipse at 25% 30%, hsl(${a},45%,28%), transparent 65%),
      linear-gradient(135deg, hsl(${c},35%,14%), hsl(${b},42%,10%))`;
  }
  return `
    radial-gradient(ellipse at 25% 30%, oklch(0.45 0.14 ${a}) 0%, transparent 55%),
    radial-gradient(ellipse at 75% 75%, oklch(0.32 0.10 ${b}) 0%, transparent 55%),
    linear-gradient(135deg, oklch(0.20 0.05 ${c}), oklch(0.10 0.02 ${b}))
  `;
}

function hash(s: string) {
  const str = typeof s === "string" ? s : "";
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h << 5) - h + str.charCodeAt(i);
  return Math.abs(h);
}
