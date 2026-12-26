import { ArrowRight } from "lucide-react";
import type { Meta } from "@/lib/cinemeta";
import { useT } from "@/lib/i18n";
import { ChristmasImage } from "./christmas-image";

/** Today's title, framed in the page header. */
export function ChristmasPick({ meta, onOpen }: { meta: Meta; onOpen: (meta: Meta) => void }) {
  const t = useT();
  return (
    <button type="button" className="christmas-pick" onClick={() => onOpen(meta)}>
      {meta.background && <ChristmasImage src={meta.background} />}
      <span className="christmas-pick-copy">
        <span className="christmas-pick-eyebrow">{t("christmas.pick.eyebrow")}</span>
        <strong>{meta.name}</strong>
        <span className="christmas-pick-meta">
          {meta.releaseInfo}
          <span className="christmas-pick-action">
            {t("View details")}
            <ArrowRight size={15} aria-hidden className="dir-icon" />
          </span>
        </span>
      </span>
    </button>
  );
}
