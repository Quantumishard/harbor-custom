import { useEffect, useEffectEvent } from "react";
import { isWeb, isWebOsTv } from "@/lib/platform";
import { useT } from "@/lib/i18n";

export function NoAudioWarning(props: {
  tenFoot: boolean;
  onUseMpv: () => void;
  onDismiss: () => void;
}) {
  const t = useT();
  const htmlOnly = isWeb() || isWebOsTv();
  const notice = props.tenFoot && htmlOnly;
  const dismiss = useEffectEvent(props.onDismiss);
  useEffect(() => {
    if (!notice) return;
    // Big Picture owns remote focus in its portalled control rail.
    const timer = window.setTimeout(() => dismiss(), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (notice)
    return (
      <div
        role="status"
        className="pointer-events-none absolute inset-x-0 top-[10%] z-30 mx-auto w-fit max-w-[60%] rounded-2xl border border-white/15 bg-black/80 px-6 py-4 text-center text-xl leading-snug text-white"
      >
        {t("player.noAudioDetected")}
      </div>
    );
  return (
    <div className="pointer-events-auto absolute inset-x-0 bottom-32 z-30 mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-white/15 bg-black/75 px-6 py-5 text-center text-white backdrop-blur-xl">
      <p className="text-[14px] leading-snug">{t("player.noAudioDetected")}</p>
      <div className="flex items-center gap-2">
        {!htmlOnly && (
          <button
            onClick={props.onUseMpv}
            className="rounded-full bg-accent px-4 py-1.5 text-[13px] font-semibold text-canvas transition-colors hover:bg-accent/90"
          >
            {t("Use mpv engine")}
          </button>
        )}
        <button
          onClick={props.onDismiss}
          className="rounded-full border border-white/20 px-4 py-1.5 text-[13px] font-medium text-white/85 transition-colors hover:bg-white/10"
        >
          {t("Dismiss")}
        </button>
      </div>
    </div>
  );
}

export function HeaderWarning(props: { onPickAnother: () => void }) {
  const t = useT();
  return (
    <div className="pointer-events-auto absolute inset-x-0 bottom-32 z-30 mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-white/15 bg-black/75 px-6 py-5 text-center text-white backdrop-blur-xl">
      <p className="text-[14px] leading-snug">
        {isWeb() || isWebOsTv()
          ? t("player.mayNotPlay")
          : t(
              "This file is flagged as not web-playable. Try the mpv backend in Settings or pick another stream.",
            )}
      </p>
      <button
        onClick={props.onPickAnother}
        className="rounded-full bg-accent px-4 py-1.5 text-[13px] font-semibold text-canvas transition-colors hover:bg-accent/90"
      >
        {t("Pick another")}
      </button>
    </div>
  );
}
