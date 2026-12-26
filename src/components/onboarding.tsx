import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { WindowControls } from "@/chrome/window-controls";
import { DoneStep } from "@/components/onboarding/done-step";
import { Dots } from "@/components/onboarding/dots";
import { LanguageStep } from "@/components/onboarding/language-step";
import { LayoutStep } from "@/components/onboarding/layout-step";
import { LookStep } from "@/components/onboarding/look-step";
import { SplashStep } from "@/components/onboarding/splash-step";
import { StreamingStep } from "@/components/onboarding/streaming-step";
import { StremioStep } from "@/components/onboarding/stremio-step";
import { SubtitlesStep } from "@/components/onboarding/subtitles-step";
import { TasteStep, TASTE_MAX } from "@/components/onboarding/taste-step";
import { TmdbStep } from "@/components/onboarding/tmdb-step";
import { WelcomeStep } from "@/components/onboarding/welcome-step";
import { TvMenuKeys } from "@/components/tv-modal-close";
import { useBigPictureActive } from "@/lib/big-picture";
import type { Meta } from "@/lib/cinemeta";
import { setVote } from "@/lib/feed/preferences";
import { useT } from "@/lib/i18n";
import { useOnboarding } from "@/lib/onboarding";
import { answerNewLook } from "@/lib/pick-a-look";
import { useSetupSteps } from "@/components/onboarding/use-setup-steps";
import { useSettings } from "@/lib/settings";
import type { ThemeSettings } from "@/lib/theme";

export function OnboardingModal() {
  const { onboarded } = useOnboarding();
  const bigPicture = useBigPictureActive();
  // Big Picture owns focus and the scroll lock while its own setup is open.
  return onboarded || bigPicture ? null : <Setup />;
}

function Setup() {
  const { finishOnboarding, replaying } = useOnboarding();
  const { update } = useSettings();
  const t = useT();
  const {
    steps,
    step,
    stepIdx,
    waiting,
    services,
    markEdited,
    next: skip,
    back,
    jump,
  } = useSetupSteps(replaying);
  const [closing, setClosing] = useState(false);
  const [tastePicks, setTastePicks] = useState<Meta[]>([]);
  const saveTmdb = useRef<(() => void) | null>(null);
  const lookAtStart = useRef<ThemeSettings | null>(null);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  const isSplash = step === "splash";
  const isTaste = step === "taste";
  const isLook = step === "look";
  const toggleTaste = (m: Meta) =>
    setTastePicks((prev) =>
      prev.some((p) => p.id === m.id)
        ? prev.filter((p) => p.id !== m.id)
        : prev.length >= TASTE_MAX
          ? prev
          : [...prev, m],
    );
  const next = () => {
    if (step === "tmdb") saveTmdb.current?.();
    if (isTaste) for (const m of tastePicks) setVote(m.id, "up", { name: m.name, type: m.type });
    skip();
  };
  const finish = () => {
    update(answerNewLook());
    setClosing(true);
    setTimeout(finishOnboarding, 320);
  };

  return (
    <div
      data-onboarding={step}
      // The look step stands at the side and leaves the window clear: it is the preview.
      className={`fixed inset-0 z-[61] flex ${
        isLook
          ? "items-stretch justify-end pb-4 pe-4 ps-4 pt-14"
          : "items-center justify-center bg-canvas/85 backdrop-blur-md"
      } ${closing ? "opacity-0 transition-opacity duration-300" : "animate-fade-in"}`}
    >
      {/* Setup covers the top bar, so it brings its own window buttons and drag area. */}
      <header
        data-tauri-drag-region
        className="absolute inset-x-0 top-0 flex h-14 items-center justify-end px-4"
      >
        <WindowControls />
      </header>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("Set up Harbor")}
        data-tv-focus-scope
        className={`relative flex flex-col overflow-hidden rounded-2xl border border-edge-soft shadow-[0_40px_80px_-20px_rgba(0,0,0,0.6)] ${
          isLook
            ? "w-[max(47vw,440px)] max-w-[720px] bg-canvas bg-[linear-gradient(var(--color-elevated),var(--color-elevated))]"
            : `max-h-[calc(100dvh-32px)] bg-elevated/95 transition-[width] duration-300 ${
                isTaste ? "w-[min(93vw,640px)]" : "w-[min(92vw,580px)]"
              }`
        } ${closing ? "scale-[0.97] opacity-0 !transition-all !duration-300" : "animate-modal-in"}`}
      >
        <TvMenuKeys key={step} onClose={() => stepIdx > 1 && !closing && back()} />
        {!isSplash && (
          <button
            onClick={finish}
            aria-label={t("Skip setup")}
            className="absolute end-5 top-5 z-10 flex h-9 w-9 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-raised hover:text-ink"
          >
            <X size={17} />
          </button>
        )}

        {isSplash ? (
          <SplashStep onAdvance={next} />
        ) : (
          <>
            <div
              key={step}
              data-onboarding-content
              onInputCapture={markEdited}
              onClickCapture={markEdited}
              className={
                isLook
                  ? "flex min-h-0 flex-1 flex-col"
                  : `flex min-h-[min(440px,100dvh-128px)] flex-col overflow-y-auto ${isTaste ? "px-8 pt-9 pb-3" : "px-12 py-10"}`
              }
            >
              <div
                className={`animate-step-in ${isLook ? "flex min-h-0 flex-1 flex-col" : isTaste ? "" : "my-auto"}`}
              >
                {step === "language" && <LanguageStep />}
                {step === "welcome" && <WelcomeStep waiting={waiting} services={services} />}
                {step === "layout" && <LayoutStep />}
                {step === "look" && <LookStep start={lookAtStart} />}
                {step === "tmdb" && <TmdbStep save={saveTmdb} />}
                {step === "stremio" && <StremioStep />}
                {step === "streaming" && <StreamingStep />}
                {step === "subtitles" && <SubtitlesStep />}
                {step === "taste" && <TasteStep selected={tastePicks} onToggle={toggleTaste} />}
                {step === "done" && <DoneStep services={services} />}
              </div>
            </div>

            <div
              data-onboarding-footer
              className="flex shrink-0 items-center justify-between border-t border-edge-soft bg-canvas/40 px-8 py-5"
            >
              <Dots
                count={steps.length - 1}
                active={Math.max(stepIdx - 1, 0)}
                onJump={(i) => jump(i + 1)}
              />
              <div className="flex items-center gap-2.5">
                {(step === "tmdb" ||
                  step === "stremio" ||
                  step === "streaming" ||
                  step === "subtitles" ||
                  step === "taste") && (
                  <button
                    key={`skip-${step}`}
                    onClick={skip}
                    className="animate-skip-in h-11 rounded-full px-4 text-[13px] font-medium text-ink-subtle transition-colors hover:text-ink"
                  >
                    {t("Skip for now")}
                  </button>
                )}
                {stepIdx > 1 && stepIdx < steps.length - 1 && (
                  <button
                    onClick={back}
                    className="h-11 rounded-full px-5 text-[14px] font-medium text-ink-muted transition-colors hover:text-ink"
                  >
                    {t("Back")}
                  </button>
                )}
                {stepIdx < steps.length - 1 ? (
                  <button
                    data-tv-initial-focus
                    onClick={next}
                    className="flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-[14px] font-semibold text-canvas transition-transform hover:scale-[1.03] active:scale-[0.97]"
                  >
                    {step === "welcome" ? t("Get Started") : t("Continue")}
                    <ArrowRight size={15} strokeWidth={2.4} className="dir-icon" />
                  </button>
                ) : (
                  <button
                    data-tv-initial-focus
                    onClick={finish}
                    className="flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-[14px] font-semibold text-canvas transition-transform hover:scale-[1.03] active:scale-[0.97]"
                  >
                    {t("Enter Harbor")}
                    <ArrowRight size={15} strokeWidth={2.4} className="dir-icon" />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
