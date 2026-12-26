import { Contrast } from "lucide-react";
import { isWindowsDesktop } from "@/lib/platform";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { StremioBtn } from "./stremio-btn";
import { BigButton } from "./big-button";
import { Tooltip } from "./tooltip";

function useHdrToSdr() {
  const { settings, update } = useSettings();
  const on = settings.playerHdrToSdr;
  const t = useT();
  const windows = isWindowsDesktop();
  const label = windows
    ? on
      ? t("Force SDR")
      : t("Default")
    : on
      ? t("HDR to SDR: On")
      : t("HDR to SDR: Off");
  const action = windows ? (on ? t("Default") : t("Force SDR")) : t("Toggle HDR to SDR");
  return { on, label, action, toggle: () => update({ playerHdrToSdr: !on }) };
}

export function HdrToggleStremioBtn() {
  const { on, toggle, label, action } = useHdrToSdr();
  return (
    <Tooltip label={label} side="bottom">
      <StremioBtn onClick={toggle} ariaLabel={action} active={on}>
        <Contrast size={26} strokeWidth={2} />
      </StremioBtn>
    </Tooltip>
  );
}

export function HdrToggleBigBtn() {
  const { on, toggle, label, action } = useHdrToSdr();
  return (
    <BigButton onClick={toggle} ariaLabel={action} tooltip={label} active={on}>
      <Contrast size={22} />
    </BigButton>
  );
}
