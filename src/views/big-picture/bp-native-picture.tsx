import type { ReactElement } from "react";
import { conflictBlocked } from "@/lib/player/shader-chain";
import { ANIME4K_MODES, type Anime4kMode, type Anime4kTier } from "@/lib/player/anime4k-modes";
import { SHADER_CATALOG } from "@/lib/player/shader-catalog";
import { useSettings } from "@/lib/settings";
import { smartPictureOn } from "@/views/player/hooks/use-anime4k";
import { useTweaks } from "@/views/settings/mpv-panel/dials";
import { useBpT } from "./bp-i18n";
import { onOff, type BpOption } from "./bp-settings-catalog";
import { useBpShaders } from "./bp-settings-commit";
import { BpOptionRow } from "./bp-settings-parts";

export function BpNativePicture({ index }: { index: number }) {
  const t = useBpT();
  const { settings: s, update } = useSettings();
  const { tweaks, setTweak } = useTweaks();
  const { anime, shader, toggle, downloads } = useBpShaders();
  const rows: ReactElement[] = [];
  function row(
    id: string,
    label: string,
    value: string,
    options: BpOption[],
    onPick: (value: string) => void,
  ) {
    const status = downloads[id];
    rows.push(
      <BpOptionRow
        key={id}
        restoreKey={id}
        index={index}
        autofocus={index === 0}
        label={label}
        value={value}
        options={options}
        columns={options.length > 2 ? 2 : undefined}
        status={
          status === "busy"
            ? t("Downloading shaders…")
            : status === "failed"
              ? t("Download failed. Check your connection and try again.")
              : undefined
        }
        onPick={onPick}
      />,
    );
    index += Math.ceil(options.length / 2);
  }
  function flag(id: string, label: string, on: boolean, set: (on: boolean) => void) {
    row(id, label, on ? "on" : "off", onOff(t), (v) => set(v === "on"));
  }

  row(
    "hdr",
    t("HDR output"),
    s.playerHdrToSdr ? "sdr" : "auto",
    [
      { value: "auto", label: t("Default") },
      { value: "sdr", label: t("Force SDR") },
    ],
    (v) => update({ playerHdrToSdr: v === "sdr" }),
  );
  flag(
    "boost",
    t("Boost SDR video toward HDR"),
    !s.playerHdrToSdr && tweaks["inverse-tone-mapping"] === "yes",
    (on) => {
      if (on && s.playerHdrToSdr) update({ playerHdrToSdr: false });
      setTweak("inverse-tone-mapping", on ? "yes" : null);
    },
  );
  flag(
    "anime4k",
    t("Enable Anime4K"),
    s.playerAnime4k && !!s.playerAnime4kFolder,
    (on) => void toggle("anime4k", on),
  );
  if (s.playerAnime4k && s.playerAnime4kFolder) {
    flag("only", t("Only on anime"), s.playerAnime4kAnimeOnly, (on) =>
      update({ playerAnime4kAnimeOnly: on }),
    );
    row(
      "tier",
      t("Quality"),
      s.playerAnime4kTier,
      [
        { value: "hq", label: t("Quality") },
        { value: "fast", label: t("Performance") },
      ],
      (v) => anime(undefined, v as Anime4kTier),
    );
    row(
      "mode",
      t("Anime4K presets"),
      s.playerAnime4kMode,
      ANIME4K_MODES.map((mode) => ({ value: mode.id, label: t(mode.label) })),
      (v) => anime(v as Anime4kMode),
    );
  }
  rows.push(
    <h3 key="more" className="my-2 font-display text-lg font-semibold">
      {t("More shaders")}
    </h3>,
  );
  for (const entry of SHADER_CATALOG) {
    if (conflictBlocked(entry, s)) continue;
    const state = s.playerShaders[entry.id];
    const enabled = !!state?.enabled && !!state.dir;
    const label = state?.dir ? t(entry.name) : t("Download {name}", { name: entry.name });
    flag(entry.id, label, enabled, (on) => void toggle(entry.id, on));
    if (enabled && entry.variants?.length) {
      row(
        entry.id + "-variant",
        t("Variant"),
        state.variant ?? entry.variants[0].id,
        entry.variants.map((variant) => ({ value: variant.id, label: t(variant.label) })),
        (variant) => shader(entry.id, { variant }),
      );
    }
  }
  return (
    <>
      {smartPictureOn(s) && (
        <p className="text-sm text-ink-muted">
          {t(
            "Smart picture is on and picks the shaders. The choices here rest until you switch it off.",
          )}
        </p>
      )}
      {rows}
    </>
  );
}
