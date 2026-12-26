import { useEffect, useRef, useState, type CSSProperties } from "react";
import { pageBorderCrop, croppedPageBlob, cropPixels } from "@/lib/manga/border-crop";
import { proxied } from "./local-reader-types";
import type { RemoteMangaStripSegment } from "@/lib/remote/protocol";
import { StripSegmentOverlay } from "./strip-segment-overlay";

export function ProxiedImg({
  url,
  enhancedUrl,
  stripSegments,
  cropBorders = false,
  preserveVerticalGaps = false,
  className,
  style,
}: {
  url: string;
  enhancedUrl?: string | null;
  stripSegments?: RemoteMangaStripSegment[];
  cropBorders?: boolean;
  preserveVerticalGaps?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const [src, setSrc] = useState(url);
  const [loaded, setLoaded] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const [originalWidth, setOriginalWidth] = useState<number | undefined>(undefined);
  const [enhanced, setEnhanced] = useState<{ original: string; url: string } | null>(null);
  const [cropped, setCropped] = useState<{
    original: string;
    preserve: boolean;
    url: string;
    width: number;
  } | null>(null);
  const cropUrl = useRef<string | null>(null);
  const activeCrop =
    cropBorders && cropped?.original === url && cropped.preserve === preserveVerticalGaps
      ? cropped
      : null;
  const triedProxy = useRef(false);
  const prev = useRef(url);
  const displayed = enhanced?.original === url ? enhanced.url : src;

  if (prev.current !== url) {
    prev.current = url;
    setSrc(url);
    setLoaded(false);
    setOriginalWidth(undefined);
    setEnhanced(null);
    setCropped(null);
    triedProxy.current = false;
  }

  useEffect(() => {
    if (!enhancedUrl) {
      setEnhanced(null);
      return;
    }
    let cancelled = false;
    // Keep the currently visible image until the replacement has decoded.
    // A broken/expired LAN capability must never hide the original page.
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.src = enhancedUrl;
    void img
      .decode()
      .then(() => {
        if (!cancelled) {
          // Both desktop models output 2x. Keep paged layouts at the source
          // intrinsic width even when a cached upgrade wins the initial load.
          if (img.naturalWidth > 0) setOriginalWidth((w) => w ?? img.naturalWidth / 2);
          setEnhanced({ original: url, url: enhancedUrl });
          setLoaded(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url, enhancedUrl]);

  useEffect(
    () => () => {
      if (cropUrl.current) URL.revokeObjectURL(cropUrl.current);
    },
    [],
  );
  useEffect(() => {
    let cancelled = false;
    if (!cropBorders || !loaded) {
      if (cropUrl.current) URL.revokeObjectURL(cropUrl.current);
      cropUrl.current = null;
      setCropped(null);
      return;
    }
    const load = async (u: string) => {
      const response = await fetch(u);
      if (!response.ok) throw new Error("Page unavailable");
      return response.blob();
    };
    void (async () => {
      const original = proxied(url);
      const info = await pageBorderCrop(original, () => load(original), preserveVerticalGaps);
      if (cancelled || !info) return;
      const blob = await load(enhanced?.original === url ? enhanced.url : original);
      const trimmed = await croppedPageBlob(blob, info.crop);
      if (cancelled) return;
      const next = URL.createObjectURL(trimmed);
      const prior = cropUrl.current;
      cropUrl.current = next;
      setCropped({
        original: url,
        preserve: preserveVerticalGaps,
        url: next,
        width: cropPixels(info.sourceWidth, info.sourceHeight, info.crop).width,
      });
      if (prior) URL.revokeObjectURL(prior);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url, displayed, loaded, cropBorders, preserveVerticalGaps]);
  return (
    <>
      <img
        ref={imageRef}
        src={activeCrop?.url ?? displayed}
        data-manga-night-artwork
        data-manga-cropped={activeCrop ? "1" : undefined}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        referrerPolicy="no-referrer"
        width={activeCrop?.width ?? originalWidth}
        onLoad={(event) => {
          if (!activeCrop && displayed === src && event.currentTarget.naturalWidth > 0)
            setOriginalWidth(event.currentTarget.naturalWidth);
          setLoaded(true);
        }}
        onError={() => {
          if (activeCrop) {
            setCropped(null);
            return;
          }
          if (enhanced?.original === url) {
            setEnhanced(null);
            return;
          }
          if (triedProxy.current) return;
          triedProxy.current = true;
          setSrc(proxied(url));
        }}
        className={`${className ?? ""} transition-opacity duration-300 motion-reduce:transition-none ${loaded ? "opacity-100" : "opacity-0"}`}
        style={style}
      />
      {loaded && imageRef.current && !!stripSegments?.length && (
        <StripSegmentOverlay image={imageRef.current} segments={stripSegments} />
      )}
    </>
  );
}
