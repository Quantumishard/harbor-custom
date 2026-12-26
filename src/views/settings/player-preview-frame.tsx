import type { ReactNode } from "react";
import { useSampleArtwork } from "@/lib/sample-artwork";

export function PlayerPreviewFrame({
  children,
  note,
  windowed = false,
  imageSrc,
  imagePosition = "center",
  sampleIndex = 3,
  interactive = false,
}: {
  children?: ReactNode;
  note?: ReactNode;
  windowed?: boolean;
  imageSrc?: string;
  imagePosition?: string;
  sampleIndex?: number;
  interactive?: boolean;
}) {
  const art = useSampleArtwork(sampleIndex);
  return (
    <figure className="hset-player-preview">
      <div className="hset-player-preview-screen" aria-hidden={!interactive} inert={!interactive}>
        {windowed && (
          <div className="hset-player-preview-titlebar">
            <span>Harbor</span>
            <span>− &nbsp; □ &nbsp; ×</span>
          </div>
        )}
        <div className="hset-player-preview-picture">
          <img
            src={imageSrc || art.background}
            alt=""
            draggable={false}
            style={{ objectPosition: imagePosition }}
          />
          {children}
        </div>
        {windowed && (
          <div className="hset-player-preview-taskbar">
            <span />
            <span />
            <span />
          </div>
        )}
      </div>
      {note && <figcaption>{note}</figcaption>}
    </figure>
  );
}
