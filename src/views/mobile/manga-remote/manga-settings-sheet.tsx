import { ArrowLeftRight, Check, Sun, Monitor } from "lucide-react";
import { useMobileRemote } from "../mobile-remote";
import { useRegisterSheet } from "../mobile-sheet-lock";
import { SHEET_EXIT_CSS, useSheetDrag, useSheetPresence } from "../remote-extras";
import { useT } from "@/lib/i18n";
import { READER_PAPER_LABEL } from "@/lib/reader-paper";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { RemoteUpscaleControl } from "../manga-read/remote-upscale-control";
import type { RemoteMangaState } from "@/lib/remote/protocol";

type Fit = RemoteMangaState["fit"];
type Bg = RemoteMangaState["bg"];

const FITS: Array<{ v: Fit; label: string }> = [
  { v: "width", label: "Fit width" },
  { v: "height", label: "Fit height" },
  { v: "original", label: "Original" },
];

const BGS: Array<{ v: Bg; label: string; color: string }> = [
  { v: "dark", label: READER_PAPER_LABEL.dark, color: "#0b0b0d" },
  { v: "gray", label: READER_PAPER_LABEL.dim, color: "#404040" },
  { v: "light", label: READER_PAPER_LABEL.light, color: "#f5f5f5" },
];

export function MangaSettingsSheet({
  open,
  onClose,
  showPreview,
  onTogglePreview,
}: {
  open: boolean;
  onClose: () => void;
  showPreview: boolean;
  onTogglePreview: (v: boolean) => void;
}) {
  const { snapshot, sendCommand } = useMobileRemote();
  const manga = snapshot.manga;
  const reduce = useReducedMotion();
  const t = useT();
  const { render, leaving } = useSheetPresence(open);
  const { handleProps, panelStyle } = useSheetDrag(onClose);
  useRegisterSheet(open);

  if (!render || !manga) return null;

  return (
    <div
      className={`fixed inset-0 z-[70] flex flex-col justify-end bg-black/60 backdrop-blur-sm ${leaving ? "harbor-sheet-scrim-out" : reduce ? "" : "animate-fade-in"}`}
      onClick={onClose}
    >
      <style>{SHEET_EXIT_CSS}</style>
      <div
        className={`flex max-h-[78vh] flex-col overflow-y-auto rounded-t-2xl border-t border-edge-soft/60 bg-elevated ${leaving ? "harbor-sheet-panel-out" : reduce ? "" : "animate-in slide-in-from-bottom-4 duration-300"}`}
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)", ...panelStyle }}
        onClick={(e) => e.stopPropagation()}
      >
        <div {...handleProps} className="shrink-0 cursor-grab touch-none active:cursor-grabbing">
          <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-ink/20" />
          <div className="flex items-center gap-2 px-5 pb-3 pt-4">
            <Sun size={18} className="text-accent" />
            <h3 className="text-[16px] font-semibold text-ink">{t("Reader settings")}</h3>
          </div>
        </div>

        <div className="flex flex-col gap-5 px-4 pb-2">
          <RemoteUpscaleControl />
          {manga.display && (
            <section className="flex shrink-0 flex-col gap-3 rounded-2xl border border-edge-soft/60 bg-surface/50 p-4">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                <Monitor size={17} className="text-accent" />
                {t("Desktop display")}
              </div>
              <div className="flex gap-2">
                <OptionButton
                  active={manga.display.fullscreen}
                  label={t("Fullscreen")}
                  onPick={() =>
                    sendCommand({
                      action: "mangaSetDisplay",
                      display: { fullscreen: !manga.display!.fullscreen },
                    })
                  }
                />
                <OptionButton
                  active={manga.display.focusMode}
                  label={t("Focus mode")}
                  onPick={() =>
                    sendCommand({
                      action: "mangaSetDisplay",
                      display: { focusMode: !manga.display!.focusMode },
                    })
                  }
                />
              </div>
              <SettingSwitch
                active={!!manga.display.cropBorders}
                label={t("Crop blank borders")}
                onPick={() =>
                  sendCommand({
                    action: "mangaSetDisplay",
                    display: { cropBorders: !manga.display!.cropBorders },
                  })
                }
              />
              <SettingSwitch
                active={!!manga.display.privateReading}
                label={t("Private reading")}
                description={t(
                  "Reading history, trackers and manga Discord presence are paused. Existing history and cached images are not removed.",
                )}
                onPick={() =>
                  sendCommand({
                    action: "mangaSetDisplay",
                    display: { privateReading: !manga.display!.privateReading },
                  })
                }
              />
              {(manga.mode === "double" || manga.mode === "book") && (
                <>
                  <SettingSwitch
                    active={manga.display.smartSpreads}
                    label={t("Intelligent double-page detection")}
                    onPick={() =>
                      sendCommand({
                        action: "mangaSetDisplay",
                        display: { smartSpreads: !manga.display!.smartSpreads },
                      })
                    }
                  />
                  <SettingSwitch
                    active={manga.display.singleCover}
                    label={t("Show first page alone")}
                    onPick={() =>
                      sendCommand({
                        action: "mangaSetDisplay",
                        display: { singleCover: !manga.display!.singleCover },
                      })
                    }
                  />
                  {manga.mode === "double" && (
                    <label className="flex flex-col gap-2 text-[12px] font-semibold text-ink-muted">
                      <span className="flex justify-between">
                        {t("Page gap")} <span>{manga.display.doubleGap}px</span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={48}
                        step={2}
                        aria-label={t("Double page gap")}
                        value={manga.display.doubleGap}
                        onChange={(e) =>
                          sendCommand({
                            action: "mangaSetDisplay",
                            display: { doubleGap: Number(e.target.value) },
                          })
                        }
                        className="reader-slider w-full"
                      />
                    </label>
                  )}
                </>
              )}
            </section>
          )}
          <section className="flex flex-col gap-2">
            <span className="px-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">
              {t("Direction")}
            </span>
            <div className="flex gap-2">
              <OptionButton
                active={!manga.rtl}
                label={t("Left to right")}
                onPick={() => sendCommand({ action: "mangaSetRtl", rtl: false })}
              />
              <OptionButton
                active={manga.rtl}
                label={t("Right to left")}
                onPick={() => sendCommand({ action: "mangaSetRtl", rtl: true })}
              />
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <span className="px-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">
              {t("Fit")}
            </span>
            <div className="flex gap-2">
              {FITS.map(({ v, label }) => (
                <OptionButton
                  key={v}
                  active={manga.fit === v}
                  label={t(label)}
                  onPick={() => sendCommand({ action: "mangaSetFit", fit: v })}
                />
              ))}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <span className="px-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">
              {t("Brightness")}
            </span>
            <div className="flex gap-2">
              {BGS.map(({ v, label, color }) => {
                const active = manga.bg === v;
                return (
                  <button
                    key={v}
                    type="button"
                    aria-label={t(label)}
                    aria-pressed={active}
                    onClick={() => sendCommand({ action: "mangaSetBg", bg: v })}
                    className={`flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold transition-transform active:scale-[0.97] ${
                      active
                        ? "bg-accent text-canvas"
                        : "bg-surface text-ink-muted ring-1 ring-edge-soft/60"
                    }`}
                  >
                    <span
                      className="h-5 w-5 shrink-0 rounded-full ring-1 ring-black/20"
                      style={{ background: color }}
                    />
                    {t(label)}
                    {active && <Check size={16} strokeWidth={2.8} />}
                  </button>
                );
              })}
            </div>
          </section>

          <p className="flex items-center gap-1.5 px-1 text-[12px] leading-snug text-ink-subtle">
            <ArrowLeftRight size={13} className="shrink-0" />
            {t("Changes apply to your computer instantly, and stay in sync both ways.")}
          </p>

          <section className="flex flex-col gap-2">
            <span className="px-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">
              {t("Strip preview")}
            </span>
            <div className="flex gap-2">
              <OptionButton
                active={showPreview}
                label={t("Show pages")}
                onPick={() => onTogglePreview(true)}
              />
              <OptionButton
                active={!showPreview}
                label={t("Hide pages")}
                onPick={() => onTogglePreview(false)}
              />
            </div>
            <p className="px-1 text-[12px] leading-snug text-ink-subtle">
              {t("Hidden strips scroll numbered pages with the same sync.")}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

function SettingSwitch({
  active,
  label,
  description,
  onPick,
}: {
  active: boolean;
  label: string;
  description?: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={active}
      onClick={onPick}
      className="flex min-h-14 w-full shrink-0 items-center gap-4 rounded-xl bg-surface px-4 py-3 text-start ring-1 ring-edge-soft/60 transition-colors active:bg-elevated"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-[14px] font-semibold leading-snug text-ink">{label}</span>
        {description && (
          <span className="text-[12px] font-normal leading-relaxed text-ink-subtle">
            {description}
          </span>
        )}
      </span>
      <span
        aria-hidden="true"
        className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${active ? "justify-end bg-accent" : "justify-start bg-ink/15"}`}
      >
        <span
          className={`h-5 w-5 rounded-full shadow-sm ${active ? "bg-canvas" : "bg-ink-muted"}`}
        />
      </span>
    </button>
  );
}

function OptionButton({
  active,
  label,
  onPick,
}: {
  active: boolean;
  label: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onPick}
      className={`flex h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-2xl px-2 text-[14px] font-semibold transition-transform active:scale-[0.97] ${
        active ? "bg-accent text-canvas" : "bg-surface text-ink-muted ring-1 ring-edge-soft/60"
      }`}
    >
      {active && <Check size={16} strokeWidth={2.8} />}
      <span className="truncate">{label}</span>
    </button>
  );
}
