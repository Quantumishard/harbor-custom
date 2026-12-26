import { useSettings } from "@/lib/settings";
import { isRtxHdrBlocked, isRtxVsrBlocked } from "@/lib/player/rtx-video-policy";
import { useT } from "@/lib/i18n";
import { SettingGroup } from "../kit";
import { ToggleRow } from "../shared";
import { ChoiceBlock, Tag } from "./choice";
import { DisplayPanelSelector } from "./display-panel-selector";

export function HdrModePicker() {
  const { settings, update } = useSettings();
  const t = useT();
  const svpAlwaysActive =
    settings.playerSvp && settings.svpVpyPath.length > 0 && settings.svpScope === "all";
  const rtxHdrUnavailable = isRtxHdrBlocked(settings.playerHdrToSdr, svpAlwaysActive);
  const rtxVsrUnavailable = isRtxVsrBlocked(svpAlwaysActive);

  const rtxHdrSub = t(
    "Nvidia RTX GPUs only. Upconverts SDR video to HDR on the GPU (turn on RTX Video HDR in the Nvidia app; needs GPU decode). Experimental. Unavailable while SVP is active for the current video.",
  );
  const rtxVsrSub = t(
    "Nvidia RTX GPUs only. Upscales SDR video with AI on the GPU (turn on RTX Video Super Resolution in the Nvidia app; needs GPU decode). Experimental. Unavailable while SVP is active for the current video.",
  );

  return (
    <>
      <SettingGroup label={t("HDR")}>
        <ChoiceBlock
          selected={!settings.playerHdrToSdr}
          onClick={() => update({ playerHdrToSdr: false })}
          label={t("Default")}
          sub={t("mpv follows Windows HDR. When HDR is off, Harbor tone maps HDR video to SDR.")}
          tags={<Tag text={t("Recommended")} accent />}
        />
        <ChoiceBlock
          selected={settings.playerHdrToSdr}
          onClick={() => update({ playerHdrToSdr: true })}
          label={t("Force SDR")}
          sub={t("Always tone map HDR video to SDR, even when Windows HDR is on.")}
        />
      </SettingGroup>

      <SettingGroup label={t("Display")}>
        <DisplayPanelSelector />
        <ToggleRow
          label={t("RTX Video HDR")}
          sub={rtxHdrSub}
          lockReason={rtxHdrUnavailable ? rtxHdrSub : undefined}
          value={settings.playerRtxHdr}
          onChange={(v) => update({ playerRtxHdr: v })}
        />
        <ToggleRow
          label={t("RTX Video Super Resolution")}
          sub={rtxVsrSub}
          lockReason={rtxVsrUnavailable ? rtxVsrSub : undefined}
          value={settings.playerRtxVsr}
          onChange={(v) => update({ playerRtxVsr: v })}
        />
      </SettingGroup>
    </>
  );
}
