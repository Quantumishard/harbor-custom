import { activeProfileId } from "@/lib/active-profile-id";
import { mountHeroBitmap } from "@/lib/scene/hero-bitmap";
import { fanartBackdrop } from "@/lib/scene/poster-bitmap";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { tmdbBackdropAtSize } from "@/lib/tmdb-backdrop-size";
import {
  firstUsableHeroBackdrop,
  isHighQualityHeroArt,
  knownHeroArtQuality,
  nextUsableHeroBackdrop,
  rememberHeroArtQuality,
} from "@/lib/hero-art-quality";

const MAX_CANDIDATES = 8;
// The old picture stays under the new one until its 700 ms fade is over.
const CROSSFADE_MS = 750;

function Layer({
  url,
  first,
  openingScene,
  fullQuality,
  onReady,
  onMeasured,
  onUnavailable,
  objectPosition = "center",
}: {
  url: string;
  first: boolean;
  openingScene: boolean;
  fullQuality: boolean;
  onReady: () => void;
  onMeasured: (suitable: boolean) => boolean;
  onUnavailable: () => void;
  objectPosition?: string;
}) {
  const lowUrl = tmdbBackdropAtSize(url, "w300");
  const highUrl = tmdbBackdropAtSize(url, fullQuality ? "original" : "w1280");
  const canBlurUp = first && lowUrl !== highUrl;
  // An original can take seconds to arrive; a sharp 1280 px copy covers the wait.
  const quickUrl = tmdbBackdropAtSize(url, "w1280");
  const showQuick = canBlurUp && fullQuality && !openingScene && quickUrl !== highUrl;
  const [quickReady, setQuickReady] = useState(false);
  const [ready, setReady] = useState(false);
  const measured = useRef(false);
  const done = (width: number, height: number) => {
    if (measured.current) return;
    measured.current = true;
    const suitable =
      isHighQualityHeroArt(width, height) ||
      // A TMDB w1280 response is intentionally capped by the user's quality setting.
      // Accept that rendition when it is close to its size ceiling and well proportioned.
      (!fullQuality &&
        tmdbBackdropAtSize(highUrl, "original") !== highUrl &&
        width >= 1200 &&
        height >= 640 &&
        width / height >= 1.45 &&
        width / height <= 2.4);
    rememberHeroArtQuality(
      url,
      suitable ? Math.max(width, 1600) : width,
      suitable ? Math.max(height, 800) : height,
    );
    if (!onMeasured(suitable)) return;
    setReady(true);
    onReady();
  };
  // Only intercept the first visible backdrop. Neighboring slides keep
  // their native preload and the same layer through the crossfade.
  const [bitmap, setBitmap] = useState(() => openingScene && fanartBackdrop.test(highUrl));
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!bitmap || !host.current) return;
    return mountHeroBitmap(host.current, highUrl, activeProfileId(), done, () => setBitmap(false));
  }, [bitmap, highUrl]);
  const face = `absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`;
  return (
    <>
      {canBlurUp && (
        <img
          src={lowUrl}
          alt=""
          aria-hidden="true"
          decoding="async"
          className="absolute inset-0 h-full w-full scale-105 object-cover blur-2xl"
        />
      )}
      {showQuick && (
        <img
          src={quickUrl}
          alt=""
          aria-hidden="true"
          decoding="async"
          onLoad={() => setQuickReady(true)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${quickReady ? "opacity-100" : "opacity-0"}`}
          style={{ objectPosition }}
        />
      )}
      {bitmap ? (
        <span ref={host} className={face} style={{ objectPosition }} aria-hidden="true" />
      ) : (
        <img
          src={highUrl}
          alt=""
          decoding="async"
          fetchPriority="high"
          ref={(el) => {
            if (el?.complete && el.naturalWidth > 0) done(el.naturalWidth, el.naturalHeight);
          }}
          onLoad={(event) =>
            done(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)
          }
          onError={() => {
            rememberHeroArtQuality(url, 0, 0);
            onUnavailable();
          }}
          className={face}
          style={{ objectPosition }}
        />
      )}
    </>
  );
}

export function HeroBackdrop({
  url,
  fallbacks = [],
  fullQuality = false,
  openingScene = false,
  objectPosition,
}: {
  url: string;
  fallbacks?: string[];
  fullQuality?: boolean;
  openingScene?: boolean;
  objectPosition?: string;
}) {
  const candidates = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const candidate of [url, ...fallbacks]) {
      if (!candidate || seen.has(candidate)) continue;
      seen.add(candidate);
      list.push(candidate);
    }
    return list.slice(0, MAX_CANDIDATES);
  }, [url, fallbacks]);
  const candidateKey = candidates.join("\n");
  const [chosen, setChosen] = useState(() => firstUsableHeroBackdrop(candidates) ?? url);
  const [layers, setLayers] = useState<{ id: number; url: string }[]>([{ id: 0, url: chosen }]);
  const nextId = useRef(1);
  // Keep the first decodable image while checking alternatives. Rejected
  // candidates must never flash over it, even when all eight are cached.
  const displayed = useRef<string | null>(null);

  useEffect(() => {
    setChosen((current) =>
      candidates.includes(current) && knownHeroArtQuality(current) !== false
        ? current
        : (firstUsableHeroBackdrop(candidates) ?? candidates[0] ?? url),
    );
  }, [candidateKey]);

  useEffect(() => {
    const id = nextId.current++;
    setLayers((prev) =>
      prev[prev.length - 1]?.url === chosen ? prev : [...prev, { id, url: chosen }],
    );
  }, [chosen]);

  const advance = useCallback(
    (from: string) => {
      setChosen((current) =>
        current === from ? (nextUsableHeroBackdrop(candidates, current) ?? current) : current,
      );
    },
    [candidateKey],
  );

  const settling = useRef(new Set<number>());
  useEffect(() => {
    const timers = settling.current;
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);
  const settle = (id: number) => {
    const timer = window.setTimeout(() => {
      settling.current.delete(timer);
      setLayers((prev) => {
        const index = prev.findIndex((layer) => layer.id === id);
        return index > 0 ? prev.slice(index) : prev;
      });
    }, CROSSFADE_MS);
    settling.current.add(timer);
  };
  if (candidates.length === 0) return null;
  return (
    <>
      {layers.map((layer) => (
        <Layer
          key={`${layer.id}:${fullQuality}`}
          url={layer.url}
          first={layer.id === 0}
          openingScene={openingScene}
          fullQuality={fullQuality}
          onReady={() => settle(layer.id)}
          onMeasured={(suitable) => {
            if (layer.url !== chosen) return false;
            if (!suitable) {
              advance(layer.url);
              if (displayed.current && candidates.includes(displayed.current)) return false;
            }
            displayed.current = layer.url;
            return true;
          }}
          onUnavailable={() => advance(layer.url)}
          objectPosition={objectPosition}
        />
      ))}
    </>
  );
}
