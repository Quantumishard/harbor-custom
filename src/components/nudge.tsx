import { ArrowRight, X } from "lucide-react";
import tmdbLogo from "@/assets/addon-logos/tmdb.png";
import { useT } from "@/lib/i18n";
import { useOnboarding } from "@/lib/onboarding";
import { useSettings } from "@/lib/settings";
import { useTmdbKeyRefused } from "@/lib/tmdb-page-settings";
import { useView } from "@/lib/view";

const MISSING = "tmdb-nudge";
const REFUSED = "tmdb-key-refused";

export function useTmdbNudgeShown(suppress = false, required = false): boolean {
  const { settings } = useSettings();
  const refused = useTmdbKeyRefused();
  const { onboarded, isDismissed } = useOnboarding();
  // Setup asks for the key itself.
  if (suppress || !onboarded || (settings.tmdbKey && !refused)) return false;
  return required || !isDismissed(refused ? REFUSED : MISSING);
}

export function TmdbNudge({ required = false }: { required?: boolean } = {}) {
  const shown = useTmdbNudgeShown(false, required);
  const refused = useTmdbKeyRefused();
  const { dismiss } = useOnboarding();
  const { openSettings } = useView();
  const t = useT();

  if (!shown) return null;

  return (
    <div
      data-tmdb-nudge
      className="group animate-nudge-in flex items-center gap-4 rounded-2xl border border-edge-soft bg-elevated/95 px-5 py-4 backdrop-blur-md shadow-[0_18px_50px_-20px_rgba(0,0,0,0.6)]"
    >
      <img
        src={tmdbLogo}
        alt="TMDB"
        className="h-10 w-10 shrink-0 rounded-full object-cover"
        draggable={false}
      />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium text-ink">
          {t(refused ? "TMDB did not accept that key." : "Add a TMDB key for the full Harbor")}
        </p>
        <p className="text-[12.5px] text-ink-subtle">
          {t("Free key unlocks Trending, In Theaters, and per-service catalogs. 60 seconds.")}
        </p>
      </div>
      <button
        data-tmdb-setup
        onClick={() => openSettings("library", "providers", "Metadata providers")}
        className="flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-canvas transition-transform hover:scale-[1.03] active:scale-[0.97]"
      >
        {t("Set up")}
        <ArrowRight size={13} strokeWidth={2.6} className="dir-icon" />
      </button>
      {!required && (
        <button
          data-tmdb-dismiss
          onClick={() => dismiss(refused ? REFUSED : MISSING)}
          aria-label={t("Dismiss")}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-raised hover:text-ink"
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
