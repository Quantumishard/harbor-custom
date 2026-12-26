import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  resetDmAppearance,
  saveDmAppearance,
  useDmAppearance,
  type DmAppearance,
} from "@/lib/social/dm-appearance";
import { useDmState, saveDmReadReceipts } from "@/lib/social/dm-store";

export function DmSettings() {
  const t = useT();
  const appearance = useDmAppearance();
  const dm = useDmState();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const run = async (action: () => void | Promise<void>) => {
    setError("");
    setSaving(true);
    try {
      await action();
    } catch {
      setError(t("Could not save this setting."));
    } finally {
      setSaving(false);
    }
  };
  const sliders: [keyof DmAppearance, string, number, number][] = [
    ["width", "Chat width", 320, 900],
    ["height", "Chat height", 300, 900],
    ["textSize", "Text size", 12, 20],
    ["spacing", "Message spacing", 4, 20],
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-edge-soft px-4 py-3">
        <span className="text-sm font-semibold text-ink">{t("Chat appearance")}</span>
        <button
          type="button"
          onClick={() => void run(resetDmAppearance)}
          className="flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-muted hover:bg-elevated hover:text-ink active:scale-[0.98]"
        >
          <RotateCcw size={13} aria-hidden />
          {t("Reset appearance")}
        </button>
      </div>
      <div className="harbor-scroll min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        <DmAppearancePreview appearance={appearance} />
        <p className="text-xs text-ink-subtle">{t("Settings apply to all conversations.")}</p>
        {sliders.map(([field, label, min, max]) => (
          <label key={field} className="block text-sm text-ink">
            <span className="flex justify-between gap-3">
              <span>{t(label)}</span>
              <span className="tabular-nums text-ink-subtle">{appearance[field]} px</span>
            </span>
            <input
              aria-label={t(label)}
              className="mt-2 w-full accent-accent"
              type="range"
              min={min}
              max={max}
              value={appearance[field]}
              onChange={(event) =>
                void run(() => saveDmAppearance({ [field]: Number(event.target.value) }))
              }
            />
          </label>
        ))}
        <label
          className="flex items-center justify-between gap-3 text-sm text-ink"
          title={t(
            "Share when you have read messages. When off, you also cannot see other people's read receipts.",
          )}
        >
          <span>{t("Read receipts")}</span>
          <input
            type="checkbox"
            checked={dm.readReceipts}
            disabled={saving || !dm.capabilities.readReceipts}
            onChange={(event) => void run(() => saveDmReadReceipts(event.target.checked))}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

export function DmAppearancePreview({ appearance }: { appearance: DmAppearance }) {
  const t = useT();
  return (
    <figure aria-label={t("Chat preview")} className="space-y-2">
      <figcaption className="flex items-center justify-between gap-2 text-xs text-ink-subtle">
        <span>{t("Live preview")}</span>
        <span className="tabular-nums" dir="ltr">
          {appearance.width} × {appearance.height}
        </span>
      </figcaption>
      <div className="flex justify-center overflow-hidden rounded-xl bg-canvas/60 p-3 ring-1 ring-edge-soft">
        <div
          className="flex max-w-full flex-col overflow-hidden rounded-lg bg-surface ring-1 ring-edge-soft"
          style={{
            width: appearance.width * 0.65,
            height: Math.min(220, Math.max(145, appearance.height * 0.32)),
          }}
        >
          <div className="flex items-center gap-2 border-b border-edge-soft p-2.5">
            <span className="size-6 shrink-0 rounded-full bg-accent/20" />
            <span className="text-xs font-medium text-ink">{t("Chat preview")}</span>
          </div>
          <div
            className="flex min-h-0 flex-1 flex-col overflow-hidden p-2.5"
            style={{ gap: appearance.spacing, fontSize: appearance.textSize }}
          >
            <div className="flex items-start gap-2">
              <span className="mt-0.5 size-5 shrink-0 rounded-full bg-accent/20" />
              <p
                dir="auto"
                className="rounded-xl rounded-ss-sm bg-elevated px-2.5 py-1.5 leading-relaxed text-ink"
              >
                {t("How was the episode?")}
              </p>
            </div>
            <p
              dir="auto"
              className="ms-7 self-end rounded-xl rounded-ee-sm bg-accent/15 px-2.5 py-1.5 leading-relaxed text-ink"
            >
              {t("That ending 😭")}
            </p>
          </div>
        </div>
      </div>
    </figure>
  );
}
