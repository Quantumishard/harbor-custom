import { useState } from "react";
import { isTvBuild } from "@/lib/platform";
import { gameLogoShape } from "@/lib/games/logo-art";

const unavailable = new Set<string>();

export function GameArt({
  src,
  fallback,
  alt = "",
  className = "",
  eager = false,
  logo = false,
  thumbnail = false,
}: {
  src: string;
  fallback?: string;
  alt?: string;
  className?: string;
  eager?: boolean;
  logo?: boolean;
  thumbnail?: boolean;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const [loaded, setLoaded] = useState("");
  const [shape, setShape] = useState<"compact" | "wide">("compact");
  // Steam serves the same artwork at 1x. Keep the original URL as a fallback
  // for titles without that variant, and leave full-screen artwork alone.
  const standard =
    thumbnail && isTvBuild() && /^https:\/\/[\w.-]+\.steamstatic\.com\//i.test(src)
      ? src.replace(/^([^?#]*)_2x(?=\.(?:jpg|png|webp)(?:[?#]|$))/i, "$1")
      : undefined;
  const source = [standard, src, fallback].find(
    (url) => url && !failed.includes(url) && !unavailable.has(url),
  );
  if (!source) return <span className={`${className} games-art-empty`} aria-hidden="true" />;
  // Identity logos are hidden until decoded; native lazy loading cannot observe a hidden image.
  return (
    <img
      className={className}
      src={source}
      alt={alt}
      loading={eager || logo ? "eager" : "lazy"}
      data-loaded={loaded === source}
      data-logo-shape={logo && loaded === source ? shape : undefined}
      decoding="async"
      onLoad={(event) => {
        setLoaded(source);
        if (logo)
          setShape(
            gameLogoShape(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight),
          );
      }}
      onError={() => {
        unavailable.add(source);
        if (unavailable.size > 200) unavailable.delete(unavailable.values().next().value!);
        setFailed((previous) => [...previous, source]);
      }}
    />
  );
}
