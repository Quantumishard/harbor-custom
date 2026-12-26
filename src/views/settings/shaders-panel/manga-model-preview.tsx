import { useState } from "react";
import { useT } from "@/lib/i18n";
import { BeforeAfter } from "./before-after";

type Sample = "mono" | "color";
type Model = "fast" | "best";
const root = "/manga-demos/";
const label = { fast: "Fast", best: "MangaJaNai" } as const;

/** Offline, identical-framing previews produced by the actual bundled model pipeline. */
export function MangaModelPreview({ monoQuality }: { monoQuality: "fast" | "best" }) {
  const t = useT();
  const [sample, setSample] = useState<Sample>("color");
  const [overrides, setOverrides] = useState<Partial<Record<Sample, Model>>>({});
  const model = overrides[sample] ?? (sample === "mono" ? monoQuality : "fast");
  const models: Model[] = sample === "mono" ? ["fast", "best"] : ["fast"];
  const variant = model;
  const buttonClass = (selected: boolean) =>
    `min-h-9 flex-1 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${selected ? "bg-accent/15 text-accent ring-1 ring-accent/40" : "bg-canvas text-ink-muted ring-1 ring-edge-soft hover:text-ink"}`;
  return (
    <BeforeAfter
      demo={{
        before: root + sample + "-before.webp",
        after: root + sample + "-" + variant + ".webp",
        credit: "Harbor",
        afterLabel: t(label[model]),
        description: t(
          "Original test illustration, compared with the actual 2× model output at the same framing. Previewing a model does not change your reading settings.",
        ),
      }}
      controls={
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-semibold text-ink-subtle">{t("Sample artwork")}</span>
            <div className="flex gap-2" role="group" aria-label={t("Sample artwork")}>
              {(["mono", "color"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={sample === value}
                  className={buttonClass(sample === value)}
                  onClick={() => setSample(value)}
                >
                  {t(value === "mono" ? "Black & white" : "Color")}
                </button>
              ))}
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-semibold text-ink-subtle">{t("Preview model")}</span>
            <div className="flex gap-2" role="group" aria-label={t("Preview model")}>
              {models.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={model === value}
                  className={buttonClass(model === value)}
                  onClick={() => setOverrides((previous) => ({ ...previous, [sample]: value }))}
                >
                  {t(label[value])}
                </button>
              ))}
            </div>
          </div>
        </div>
      }
    />
  );
}
