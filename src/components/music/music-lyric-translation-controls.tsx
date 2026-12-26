import { Dropdown } from "@/components/dropdown";
import { Globe2, Loader2 } from "@/components/icons/music-icons";
import { LANGUAGES, useT, type UiLanguage } from "@/lib/i18n";
import type { LyricTranslationController } from "@/lib/music/use-lyric-translation";

export function MusicLyricTranslationControls({
  translation,
}: {
  translation: LyricTranslationController;
}) {
  const t = useT();
  return (
    <>
      <Dropdown
        value={translation.target}
        onChange={(value) => translation.setTarget(value as UiLanguage)}
        ariaLabel={t("Translate lyrics to")}
        size="sm"
        options={LANGUAGES.map(({ code, nativeLabel }) => ({
          value: code,
          label: nativeLabel,
          dir: "auto",
        }))}
        className="w-[8.5rem] [&>button]:h-7 [&>button]:rounded-full [&>button]:bg-white/[0.06] [&>button]:px-2.5 [&>button]:text-[12px]"
      />
      <button
        type="button"
        className="music-now-lyric-translate"
        data-on={translation.visible ? "1" : undefined}
        data-failed={translation.failed ? "1" : undefined}
        aria-pressed={translation.visible}
        disabled={translation.pending}
        onClick={() => void translation.toggle()}
        title={translation.visible ? t("Show original") : t("Translate")}
      >
        {translation.pending ? (
          <Loader2 size={14} className="animate-spin" />
        ) : (
          <Globe2 size={14} />
        )}
        <span>
          {translation.pending
            ? `${t("Translate")}.`
            : translation.failed
              ? t("Try again")
              : translation.visible
                ? t("Show original")
                : t("Translate")}
        </span>
      </button>
    </>
  );
}
