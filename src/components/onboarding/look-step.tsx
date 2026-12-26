import { useEffect, useRef, useState, type RefObject } from "react";
import { useT } from "@/lib/i18n";
import { putOnLook, SETUP_LOOKS } from "@/lib/pick-a-look";
import { useSettings } from "@/lib/settings";
import { getThemeById, type ThemeSettings } from "@/lib/theme";
import { PreviewImage } from "@/views/settings/preview-image";

/** `start` holds what was on when setup came here, so that no click on a look can lose it. */
export function LookStep({ start }: { start: RefObject<ThemeSettings | null> }) {
  const { settings, update } = useSettings();
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  const [before] = useState(() => (start.current ??= settings.theme));
  const own = getThemeById(before.preset);
  const looks = [
    ...(SETUP_LOOKS.some(({ id }) => id === before.preset)
      ? []
      : [
          {
            id: before.preset,
            name: own?.name ?? t("Your own colors"),
            blurb: t("The look you have now."),
            previewImage: own?.previewImage,
            ground: before.customColors?.canvas ?? own?.swatch[0],
          },
        ]),
    ...SETUP_LOOKS.map((look) => ({
      ...look,
      blurb: t(look.blurb),
      ground: look.swatch[0],
    })),
  ];

  // The chosen one is not always among the first.
  useEffect(() => {
    list.current?.querySelector("[aria-checked='true']")?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <>
      <div className="flex shrink-0 flex-col gap-2 pe-20 ps-8 pb-5 pt-7">
        <h2 className="font-display text-[26px] font-medium leading-tight tracking-tight text-ink">
          {t("Pick a look")}
        </h2>
        <p className="text-[14px] leading-relaxed text-ink-muted">
          {t("Pick one and Harbor puts it on. You can switch later in Settings under Appearance.")}
        </p>
      </div>
      <div
        ref={list}
        role="radiogroup"
        aria-label={t("Pick a look")}
        className="grid min-h-0 flex-1 auto-rows-max grid-cols-2 gap-x-5 gap-y-6 overflow-y-auto px-8 pb-8 pt-1"
      >
        {looks.map((look) => {
          const selected = settings.theme.preset === look.id;
          return (
            <button
              key={look.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => update({ theme: putOnLook(before, look.id) })}
              className="group flex flex-col gap-3 rounded-2xl text-start"
            >
              <span
                className={`block w-full overflow-hidden rounded-xl border-2 bg-canvas transition-colors duration-200 ease-out ${
                  selected ? "border-ink" : "border-edge-soft group-hover:border-edge"
                }`}
              >
                <PreviewImage
                  src={look.previewImage}
                  style={{ background: look.ground }}
                  className="block aspect-[16/10] w-full select-none object-cover object-top"
                />
              </span>
              <span className="flex flex-col gap-1.5">
                <span className="flex items-center gap-2">
                  <span
                    className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-200 ${
                      selected ? "border-ink" : "border-edge"
                    }`}
                  >
                    {selected && <span className="h-2 w-2 rounded-full bg-ink" />}
                  </span>
                  <span
                    className={`text-[15px] tracking-tight transition-colors duration-200 ${
                      selected
                        ? "font-semibold text-ink"
                        : "font-medium text-ink-muted group-hover:text-ink"
                    }`}
                  >
                    {look.name}
                  </span>
                </span>
                <span className="ps-[26px] text-[13px] leading-relaxed text-ink-muted">
                  {look.blurb}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}
