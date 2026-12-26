import { Poster, usePosterChain } from "@/components/poster";
import { narrowMediaType, type MetaType } from "@/lib/cinemeta";
import { useSettings } from "@/lib/settings";

export function ResultPoster({
  id,
  type,
  poster,
  className,
  width,
}: {
  id: string;
  type: MetaType;
  poster?: string;
  className?: string;
  width?: number;
}) {
  const { settings } = useSettings();
  const chain = usePosterChain(settings.rpdbKey, id, poster, narrowMediaType(type));
  return (
    <Poster
      paceArtwork
      cardWidth={width}
      src={chain.src}
      seed={id}
      ratio="portrait"
      className={className}
      onError={chain.onError}
    />
  );
}
