import { Check, Layers } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ANIME4K_MODES } from "@/lib/player/anime4k-modes";
import { conflictBlocked } from "@/lib/player/shader-chain";
import { BpOptionRow } from "@/views/big-picture/bp-settings-parts";
import { SHADER_CATALOG } from "@/lib/player/shader-catalog";
import { smartPictureOn, type Anime4kChoice } from "@/views/player/hooks/use-anime4k";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { PlayerMenuKeys } from "../menu-keys";
import { useMenuSide } from "../menu-side";
import { SmartPictureMenu, useSmartPictureRunning } from "./smart-picture-menu";
import { Tooltip } from "./tooltip";
import { KeyChips } from "./hotkey-label";
import { watchMenuDismiss } from "@/lib/player/overlay-dismiss";

const A4K_OPTIONS: Array<{ id: Anime4kChoice; label: string }> = [
  { id: "auto", label: "Auto" },
  { id: "off", label: "Off" },
  ...ANIME4K_MODES.map((m) => ({ id: m.id as Anime4kChoice, label: m.label })),
];

export function ShaderMenu({
  mode,
  onMode,
  anime4kAvailable,
  onOpenChange,
  iconUrl,
  processor = false,
  bigPicture = false,
}: {
  mode: Anime4kChoice;
  onMode: (m: Anime4kChoice) => void;
  anime4kAvailable: boolean;
  onOpenChange?: (open: boolean) => void;
  iconUrl?: string;
  processor?: boolean;
  bigPicture?: boolean;
}) {
  const t = useT();
  const { settings, update } = useSettings();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const { measure } = useMenuSide(wrap, 340);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);
  useEffect(() => {
    if (!open) return;
    return watchMenuDismiss(wrap, () => setOpen(false));
  }, [open]);

  const shaderMap = settings.playerShaders ?? {};
  const installed = SHADER_CATALOG.filter((e) => processor || shaderMap[e.id]?.dir);
  const smartOn = !processor && smartPictureOn(settings);
  const smartRunning = useSmartPictureRunning();
  // Smart picture replaces the upscalers and sharpeners; tone mapping still runs.
  const listed = smartOn ? installed.filter((e) => e.stage === "tonemap") : installed;

  if (!smartOn && !anime4kAvailable && installed.length === 0) return null;

  const a4kActive = mode !== "auto" && mode !== "off";
  const activeCount =
    (smartOn ? (smartRunning ? 1 : 0) : a4kActive ? 1 : 0) +
    listed.filter((e) => shaderMap[e.id]?.enabled).length;
  const accent = open || activeCount > 0;

  const toggleShader = (id: string) => {
    const cur = shaderMap[id];
    update({ playerShaders: { ...shaderMap, [id]: { ...cur, enabled: !cur?.enabled } } });
  };

  if (bigPicture) {
    let index = 2;
    function row(
      id: string,
      label: string,
      value: string,
      options: { value: string; label: string }[],
      onPick: (value: string) => void,
    ) {
      const first = index;
      index += Math.ceil(options.length / 2);
      return (
        <BpOptionRow
          key={id}
          index={first}
          restoreKey={`shaders:${id}`}
          label={label}
          value={value}
          options={options}
          columns={2}
          autofocus={false}
          onPick={onPick}
        />
      );
    }
    return (
      <>
        {row(
          "anime4k",
          t("Anime4K"),
          mode,
          A4K_OPTIONS.filter((o) => o.id !== "auto").map((o) => ({
            value: o.id,
            label: t(o.label),
          })),
          (value) => onMode(value as Anime4kChoice),
        )}
        {a4kActive &&
          row(
            "quality",
            t("Quality"),
            settings.playerAnime4kTier,
            [
              { value: "hq", label: t("Quality") },
              { value: "fast", label: t("Performance") },
            ],
            (tier) => update({ playerAnime4kTier: tier === "hq" ? "hq" : "fast" }),
          )}
        {listed.flatMap((entry) => {
          if (conflictBlocked(entry, settings)) return [];
          const state = shaderMap[entry.id];
          const on = !!state?.enabled;
          const rows = [
            row(
              entry.id,
              t(entry.name),
              on ? "on" : "off",
              [
                { value: "on", label: t("On") },
                { value: "off", label: t("Off") },
              ],
              (value) => {
                if ((value === "on") !== on) toggleShader(entry.id);
              },
            ),
          ];
          if (on && entry.variants?.length) {
            rows.push(
              row(
                entry.id + "-variant",
                t("Variant"),
                state.variant ?? entry.variants[0].id,
                entry.variants.map((v) => ({ value: v.id, label: t(v.label) })),
                (variant) =>
                  update({ playerShaders: { ...shaderMap, [entry.id]: { ...state, variant } } }),
              ),
            );
          }
          return rows;
        })}
      </>
    );
  }

  const choices = (processor || open) && (
    <div className="p-2">
      {smartOn && <SmartPictureMenu mode={mode} onMode={onMode} />}
      {!smartOn && anime4kAvailable && (
        <>
          <div className="flex items-center justify-between gap-2 px-3 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-ink-subtle">
            <span>{t("Anime4K")}</span>
            <KeyChips ids={["playerAnime4kToggle"]} />
          </div>
          <div className="mb-1 flex flex-col gap-0.5">
            {A4K_OPTIONS.filter((o) => !processor || o.id !== "auto").map((o) => {
              const sel = o.id === mode;
              return (
                <button
                  data-bp-focusable={processor || undefined}
                  data-bp-chip={processor || undefined}
                  key={o.id}
                  onClick={() => onMode(o.id)}
                  className={`flex h-9 w-full items-center justify-between rounded-lg px-3 text-start text-[13.5px] transition-colors ${
                    sel
                      ? "bg-elevated text-ink ring-1 ring-edge"
                      : "text-ink-muted hover:bg-canvas/55 hover:text-ink"
                  }`}
                >
                  <span className={sel ? "font-medium" : ""}>{t(o.label)}</span>
                  <span className="flex items-center gap-2">
                    {o.id === "auto" && <KeyChips ids={["playerAnime4kOn"]} />}
                    {o.id === "off" && <KeyChips ids={["playerAnime4kOff"]} />}
                    {sel && <Check size={15} strokeWidth={2.6} className="text-accent" />}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {listed.length > 0 ? (
        <>
          <div className="px-3 pt-1.5 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-ink-subtle">
            {processor ? t("Shaders") : t("Installed shaders")}
          </div>
          <div className="flex flex-col gap-0.5">
            {listed.map((e) => {
              const st = shaderMap[e.id];
              const on = !!st?.enabled;
              const variantLabel =
                e.variants?.find((v) => v.id === st?.variant)?.label ?? e.variants?.[0]?.label;
              return (
                <div key={e.id} className="flex items-center gap-1">
                  <button
                    data-bp-focusable={processor || undefined}
                    data-bp-chip={processor || undefined}
                    role="switch"
                    aria-checked={on}
                    onClick={() => toggleShader(e.id)}
                    className={`flex min-h-9 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start text-[13.5px] transition-colors ${
                      on
                        ? "bg-elevated text-ink ring-1 ring-edge"
                        : "text-ink-muted hover:bg-canvas/55 hover:text-ink"
                    }`}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className={on ? "font-medium" : ""}>{t(e.name)}</span>
                      {variantLabel && (
                        <span className="truncate text-[10.5px] text-ink-subtle">
                          {t(variantLabel)}
                        </span>
                      )}
                    </span>
                    <span
                      className={`flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors ${
                        on ? "justify-end bg-accent" : "justify-start bg-canvas/70"
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-full ${on ? "bg-on-accent" : "bg-white"}`}
                      />
                    </span>
                  </button>
                  {processor && on && e.variants && e.variants.length > 1 && (
                    <button
                      data-bp-focusable
                      data-bp-chip
                      className="shrink-0 rounded-lg bg-raised px-3 py-2 text-sm"
                      onClick={() => {
                        const variants = e.variants!;
                        const index = Math.max(
                          0,
                          variants.findIndex((v) => v.id === st?.variant),
                        );
                        update({
                          playerShaders: {
                            ...shaderMap,
                            [e.id]: { ...st, variant: variants[(index + 1) % variants.length].id },
                          },
                        });
                      }}
                    >
                      {t("Mode")}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      ) : smartOn ? null : (
        <div className="px-3 py-2 text-[11.5px] leading-snug text-ink-subtle">
          {t("Install more shaders in Settings, Shaders to switch between them here.")}
        </div>
      )}
    </div>
  );
  if (processor) return choices;
  return (
    <div ref={wrap} className="relative">
      <Tooltip label={t("Shaders")} hidden={open}>
        <button
          onClick={() => {
            if (!open) measure();
            setOpen((o) => !o);
          }}
          aria-label={t("Shaders")}
          className={`flex h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2 transition-[background-color,color] ${
            accent
              ? "bg-white/22 text-white hover:bg-white/30"
              : "text-white/85 hover:bg-white/10 hover:text-white"
          }`}
        >
          {iconUrl ? (
            <img
              src={iconUrl}
              alt=""
              className="h-[22px] w-[22px] shrink-0 select-none object-contain"
              draggable={false}
            />
          ) : (
            <Layers size={19} strokeWidth={1.9} />
          )}
          {activeCount > 0 ? (
            <span className="text-[11px] font-bold tracking-wider">{activeCount}</span>
          ) : null}
        </button>
      </Tooltip>
      {open && (
        <div
          data-back-layer
          data-tv-focus-scope
          className="fixed end-14 bottom-[150px] max-h-[calc(100vh-174px)] w-[340px] max-w-[calc(100vw-72px)] overflow-y-auto rounded-md bg-elevated shadow-[0_10px_30px_-12px_rgba(0,0,0,0.6)] animate-menu-pop"
        >
          <PlayerMenuKeys onClose={() => setOpen(false)} />
          {choices}
        </div>
      )}
    </div>
  );
}
