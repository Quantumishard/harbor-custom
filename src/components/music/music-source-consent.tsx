import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Check } from "@/components/icons/music-icons";
import { ModalShell } from "@/components/modal-shell";
import { useT } from "@/lib/i18n";
import { openUrl } from "@/lib/window";
import {
  acceptMusicSources,
  getMusicSourceConsent,
  getMusicSourceConsentServer,
  subscribeMusicSourceConsent,
  peekMusicSourceConsentFocus,
  takeMusicSourceConsentRetry,
  GATED_MUSIC_SOURCES,
  MUSIC_SOURCE_CONSENT_EVENT,
  type GatedMusicSource,
} from "@/lib/music/source-consent";
import { MusicServiceLogo } from "./music-service-logo";

const TERMS: Record<GatedMusicSource, { name: string; url: string }> = {
  youtube: { name: "YouTube", url: "https://www.youtube.com/t/terms" },
  soundcloud: { name: "SoundCloud", url: "https://soundcloud.com/terms-of-use" },
  spotify: { name: "Spotify", url: "https://www.spotify.com/legal/end-user-agreement/" },
};

export function MusicSourceConsent() {
  const t = useT();
  const id = useId();
  const consent = useSyncExternalStore(
    subscribeMusicSourceConsent,
    getMusicSourceConsent,
    getMusicSourceConsentServer,
  );
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<GatedMusicSource[]>([]);

  useEffect(() => {
    const show = () => {
      const focus = peekMusicSourceConsentFocus();
      const already = GATED_MUSIC_SOURCES.filter((source) => consent.sources[source]);
      setPicked(focus && !already.includes(focus) ? [...already, focus] : already);
      setOpen(true);
    };
    window.addEventListener(MUSIC_SOURCE_CONSENT_EVENT, show);
    return () => window.removeEventListener(MUSIC_SOURCE_CONSENT_EVENT, show);
  }, [consent]);

  if (!open) return null;
  const toggle = (source: GatedMusicSource) =>
    setPicked((current) =>
      current.includes(source) ? current.filter((item) => item !== source) : [...current, source],
    );

  const cancel = () => {
    takeMusicSourceConsentRetry();
    setOpen(false);
  };

  return (
    <ModalShell closing={false} onDismiss={cancel} width={560} labelledBy={id}>
      <h2
        id={id}
        className="shrink-0 px-6 pb-3 pt-6 text-[17px] font-semibold tracking-tight text-ink"
      >
        {t("music.consent.title")}
      </h2>
      <div
        className="min-h-0 overflow-y-auto px-6 pb-6 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        tabIndex={0}
      >
        <fieldset>
          <legend className="mb-2.5 text-[13px] font-semibold text-ink">
            {t("music.consent.enable")}
          </legend>
          <div className="divide-y divide-edge-soft overflow-hidden rounded-md bg-elevated">
            {GATED_MUSIC_SOURCES.map((source) => (
              <div
                key={source}
                className="flex items-center gap-x-4 pe-4 max-sm:flex-col max-sm:items-stretch max-sm:pb-1"
              >
                <label className="flex min-h-[52px] flex-1 cursor-pointer items-center gap-3 ps-4 text-[14px] font-medium text-ink">
                  <span className="relative grid size-5 shrink-0 place-items-center">
                    <input
                      type="checkbox"
                      checked={picked.includes(source)}
                      onChange={() => toggle(source)}
                      className="peer size-5 cursor-pointer appearance-none rounded-[5px] border-[1.5px] border-ink-subtle transition-colors checked:border-accent checked:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    />
                    <Check
                      size={14}
                      aria-hidden="true"
                      className="pointer-events-none absolute text-canvas opacity-0 peer-checked:opacity-100"
                    />
                  </span>
                  <MusicServiceLogo source={source} size={20} />
                  {TERMS[source].name}
                </label>
                <button
                  type="button"
                  onClick={() => openUrl(TERMS[source].url)}
                  className="min-h-11 rounded text-start text-[12.5px] max-sm:-mt-3 max-sm:ms-20 text-ink-muted underline decoration-ink-subtle underline-offset-4 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {t("music.consent.readTerms", { service: TERMS[source].name })}
                </button>
              </div>
            ))}
          </div>
        </fieldset>
        <div className="mt-5 flex flex-col gap-3 text-[13px] leading-relaxed text-ink-muted">
          <p>{t("music.consent.hosting")}</p>
          <p>{t("music.consent.terms")}</p>
          <p>{t("music.consent.responsibility")}</p>
          <p>{t("music.consent.rights")}</p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-edge-soft px-6 py-4">
        <button
          type="button"
          onClick={cancel}
          className="harbor-press-pop h-10 rounded-md bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:text-ink"
        >
          {t("common.cancel")}
        </button>
        <button
          type="button"
          disabled={picked.length === 0}
          onClick={() => {
            acceptMusicSources(picked);
            setOpen(false);
            takeMusicSourceConsentRetry()?.();
          }}
          className="harbor-press-pop h-10 rounded-md bg-ink px-4 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {t("music.consent.accept")}
        </button>
      </div>
    </ModalShell>
  );
}
