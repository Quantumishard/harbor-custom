import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { isRtl, useT, useUiLanguage } from "@/lib/i18n";

export function ReaderDock({
  hasPrev,
  hasNext,
  nextLeft,
  onPrev,
  onNext,
  extra,
  options,
}: {
  hasPrev: boolean;
  hasNext: boolean;
  nextLeft: boolean;
  onPrev: () => void;
  onNext: () => void;
  extra?: React.ReactNode;
  options?: React.ReactNode;
}) {
  const t = useT();
  const flow = nextLeft === isRtl(useUiLanguage()) ? "" : "flex-row-reverse";
  const Back = nextLeft ? ChevronsRight : ChevronsLeft;
  const Forward = nextLeft ? ChevronsLeft : ChevronsRight;
  return (
    <div
      className="bg-gradient-to-t from-[#0b0b0d]/95 to-transparent pt-9"
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 14px)" }}
    >
      {options && <div className="mb-2 flex justify-center px-4">{options}</div>}
      <div className={`flex ${flow} items-center justify-center gap-3 px-4`}>
        <ChapterButton
          flow={flow}
          label={t("Previous chapter")}
          disabled={!hasPrev}
          onPress={onPrev}
        >
          <Back size={20} strokeWidth={2.4} />
          <span>{t("Prev")}</span>
        </ChapterButton>
        {extra}
        <ChapterButton flow={flow} label={t("Next chapter")} disabled={!hasNext} onPress={onNext}>
          <span>{t("Next")}</span>
          <Forward size={20} strokeWidth={2.4} />
        </ChapterButton>
      </div>
    </div>
  );
}

function ChapterButton({
  flow,
  label,
  disabled,
  onPress,
  children,
}: {
  flow: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onPress}
      className={`flex ${flow} h-11 items-center gap-1.5 rounded-full bg-elevated/70 px-4 text-[13.5px] font-semibold text-ink ring-1 ring-edge-soft/50 backdrop-blur-xl transition-transform active:scale-95 disabled:opacity-30 disabled:active:scale-100 motion-reduce:transition-none`}
    >
      {children}
    </button>
  );
}
