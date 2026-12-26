import type { ComponentType } from "react";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { configureDevices, useDevices } from "@/lib/devices/network";
import { preferencePatch } from "@/lib/devices/preferences";

export function ProcessorHdrControls({
  Toggle,
  tv,
}: {
  tv?: { hevc: boolean; rtx: boolean };
  Toggle: ComponentType<{
    label: string;
    value: boolean;
    change: (on: boolean) => void;
    index?: number;
    restoreKey?: string;
  }>;
}) {
  const t = useT();
  const { settings, update } = useSettings();
  const { options: o } = useDevices();
  const hdr = o.hdr && !settings.playerHdrToSdr;
  return (
    <>
      {(!tv || tv.hevc) && (
        <>
          <Toggle
            index={2}
            restoreKey="hdr:output"
            label="HDR10"
            value={hdr}
            change={(hdr) => {
              configureDevices({ hdr });
              update({ playerHdrToSdr: !hdr });
            }}
          />
          <Toggle
            index={3}
            restoreKey="hdr:boost"
            label={t("Boost SDR to HDR")}
            value={hdr && settings.mpvTweaks?.["inverse-tone-mapping"] === "yes"}
            change={(on) => {
              if (on) configureDevices({ hdr: true });
              update({
                ...preferencePatch(settings, "inverse-tone-mapping", on),
                ...(on ? { playerHdrToSdr: false } : {}),
              });
            }}
          />
          {(!tv || tv.rtx) && (
            <Toggle
              index={4}
              restoreKey="hdr:rtx"
              label={t("RTX Video HDR")}
              value={!!settings.playerRtxHdr && hdr}
              change={(on) => {
                if (on) configureDevices({ hdr: true });
                update({ playerRtxHdr: on, ...(on ? { playerHdrToSdr: false } : {}) });
              }}
            />
          )}
        </>
      )}
      {(!tv || tv.rtx) && (
        <Toggle
          index={tv?.hevc ? 5 : 2}
          restoreKey="hdr:vsr"
          label={t("RTX Video Super Resolution")}
          value={!!settings.playerRtxVsr}
          change={(on) => update({ playerRtxVsr: on })}
        />
      )}
    </>
  );
}
