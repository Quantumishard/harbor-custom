import { isAndroidSettings } from "../desktop-only";
import { AlertTriangle } from "../icons";
import { useEffect, useState } from "react";
import { isLinuxDesktop, isMacDesktop, isWindowsDesktop } from "@/lib/platform";
import { mpvWindowPolicy } from "@/lib/player/mpv-window-policy";
import { probeMpv, type MpvProbe } from "@/lib/player/mpv";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { ROW_DESC, SettingGroup, SettingRow } from "../kit";
import { ToggleRow } from "../shared";
import { BandwidthInput } from "./bandwidth-section";
import { ChoiceBlock, Tag } from "./choice";
import { DesktopOnlyBlock, isTauri } from "./internals";
import { HdrModePicker } from "./hdr-mode";
import { DisplayPanelSelector } from "./display-panel-selector";
import { DisplayPickerRow } from "./display-picker";
import { ExternalPlayerSection } from "./external-player-section";

export function PlayerEnginePanel() {
  const { settings, update } = useSettings();
  const t = useT();
  const [mpvProbe, setMpvProbe] = useState<MpvProbe | null>(null);
  const linuxEmbeddedHdrAvailable = mpvProbe?.linux_embedded_hdr_experimental === true;
  const { linuxHdrWindow, linuxHdrEmbedded } = mpvWindowPolicy(
    settings,
    isLinuxDesktop(),
    linuxEmbeddedHdrAvailable,
  );

  useEffect(() => {
    if (!isTauri || isAndroidSettings()) return;
    let cancelled = false;
    void probeMpv().then((p) => {
      if (!cancelled) setMpvProbe(p);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const macEdrSub = t(
    "Sends HDR to the display through macOS EDR instead of mapping it down to SDR. Needs HDR-to-SDR tonemapping off, mpv embedded, and a display with HDR headroom. Takes effect on the next video. Experimental: color can look flat, and an SDR video after an HDR one may need a window resize.",
  );

  const choices: Array<{
    id: "auto" | "html5" | "mpv";
    label: string;
    sub: string;
    recommended?: boolean;
  }> = [
    {
      id: "auto",
      label: t("Auto"),
      sub: t(
        "mpv on the desktop app, HTML5 in the browser. The right engine without thinking about it.",
      ),
      recommended: true,
    },
    {
      id: "html5",
      label: "HTML5",
      sub: t("Native webview playback. Smooth and integrated, but limited codec coverage."),
    },
    {
      id: "mpv",
      label: "mpv",
      sub: t("Harbor's full video engine. Plays anything you throw at it."),
    },
  ];

  return (
    <DesktopOnlyBlock>
      <div className="flex flex-col gap-5">
        <SettingGroup label={t("Engine")}>
          {choices.map((c) => (
            <ChoiceBlock
              key={c.id}
              selected={settings.playerEngine === c.id}
              onClick={() => update({ playerEngine: c.id })}
              label={c.label}
              sub={c.sub}
              tags={c.recommended ? <Tag accent text={t("Recommended")} /> : undefined}
            />
          ))}
          {mpvProbe && !mpvProbe.available && (
            <div className="flex items-start gap-2.5 rounded-[10px] bg-elevated px-4 py-3">
              <AlertTriangle
                size={18}
                strokeWidth={2.2}
                className="mt-[2px] shrink-0 text-danger"
              />
              <span className="flex min-w-0 flex-1 flex-col gap-2">
                <span className={`max-w-[66ch] ${ROW_DESC}`}>
                  {t(
                    "libmpv did not load, so playback falls back to HTML5 and formats like MKV may refuse to play. On Linux, install your distribution's libmpv package, then restart Harbor.",
                  )}
                </span>
                {mpvProbe.error && (
                  <span className="break-words rounded-[6px] bg-canvas px-2.5 py-1.5 font-mono text-[15.5px] leading-[22px] text-ink-subtle">
                    {mpvProbe.error}
                  </span>
                )}
              </span>
            </div>
          )}
        </SettingGroup>

        <ExternalPlayerSection />

        {/* These only change Harbor's built-in mpv, so they are hidden when the user's own mpv is on. */}
        {(isAndroidSettings() || !settings.playerExternalMpv) && (
          <SettingGroup label={t("mpv window")}>
            <ToggleRow
              desktopOnly
              label={t("Embed mpv inside Harbor window")}
              sub={t(
                "Renders mpv inline so playback lives in Harbor itself. Turn off to open it in a separate window instead.",
              )}
              value={linuxHdrEmbedded || (settings.playerMpvEmbed && !linuxHdrWindow)}
              onChange={(v) => update({ playerMpvEmbed: v })}
              lockReason={
                linuxHdrWindow
                  ? t(
                      "True HDR, separate window is selected. That mode always plays in its own window, so mpv cannot be embedded. Choose a different HDR mode to change this.",
                    )
                  : linuxHdrEmbedded
                    ? t("True HDR, embedded")
                    : undefined
              }
            />
            {isAndroidSettings() ? (
              <>
                <SettingRow desktopOnly label={t("Separate window display")} />
                <SettingRow desktopOnly label={t("Cover the taskbar")} />
              </>
            ) : (
              !settings.playerMpvEmbed &&
              !linuxHdrWindow &&
              !linuxHdrEmbedded && (
                <>
                  <DisplayPickerRow
                    label={t("Separate window display")}
                    desc={t(
                      "Which monitor the separate mpv window opens on. Harbor's own window stays where it is.",
                    )}
                    newId="player:separate-display"
                    value={settings.playerSeparateDisplay}
                    onChange={(playerSeparateDisplay) => update({ playerSeparateDisplay })}
                  />
                  <ToggleRow
                    desktopOnly
                    label={t("Cover the taskbar")}
                    sub={t(
                      "Span the whole screen including the taskbar. Turn off to keep the taskbar visible on that monitor.",
                    )}
                    value={settings.playerSeparateCoverTaskbar}
                    onChange={(v) => update({ playerSeparateCoverTaskbar: v })}
                    newId="player:cover-taskbar"
                  />
                </>
              )
            )}
          </SettingGroup>
        )}

        {isWindowsDesktop() ? (
          <HdrModePicker />
        ) : isLinuxDesktop() ? (
          <SettingGroup label={t("HDR")}>
            <ChoiceBlock
              selected={settings.playerHdrToSdr}
              onClick={() => update({ playerHdrToSdr: true })}
              label={t("Tonemap to SDR")}
              sub={t("Maps HDR sources to SDR. Works with embedded playback and SDR displays.")}
              tags={<Tag accent text={t("Recommended")} />}
            />
            <ChoiceBlock
              selected={linuxHdrWindow}
              onClick={() => update({ playerHdrToSdr: false, playerLinuxEmbeddedHdr: false })}
              label={t("True HDR, separate window")}
              sub={t(
                "Uses mpv's native window and automatic Wayland color management (mpv 0.41 or newer recommended). Requires a compatible GPU driver, compositor and HDR-enabled display. X11 falls back to SDR. Restart playback to apply.",
              )}
              tags={<Tag text={t("Experimental")} />}
            />
            {linuxEmbeddedHdrAvailable && (
              <ChoiceBlock
                selected={linuxHdrEmbedded}
                onClick={() => update({ playerHdrToSdr: false, playerLinuxEmbeddedHdr: true })}
                label={t("True HDR, embedded")}
                sub={
                  t("Experimental") +
                  ". Native Wayland 10-bit video surface. Restart playback to apply."
                }
                tags={<Tag text={t("Experimental")} />}
              />
            )}
            <DisplayPanelSelector />
          </SettingGroup>
        ) : (
          <SettingGroup label={t("HDR")}>
            <ToggleRow
              label={t("HDR-to-SDR tonemapping")}
              sub={t("Maps HDR sources to SDR using bt.2446a. Recommended on SDR displays.")}
              value={settings.playerHdrToSdr}
              onChange={(v) => update({ playerHdrToSdr: v })}
            />
            {(isMacDesktop() || isAndroidSettings()) && (
              <ToggleRow
                desktopOnly
                label={t("True HDR, embedded")}
                sub={macEdrSub}
                lockReason={settings.playerHdrToSdr ? macEdrSub : undefined}
                value={settings.playerMacEdr}
                onChange={(v) => update({ playerMacEdr: v })}
              />
            )}
            {isAndroidSettings() && (
              <>
                <SettingRow desktopOnly label={t("RTX Video HDR")} />
                <SettingRow desktopOnly label={t("RTX Video Super Resolution")} />
              </>
            )}
            <DisplayPanelSelector />
          </SettingGroup>
        )}

        <SettingGroup label={t("Casting")}>
          <SettingRow
            label={t("Device compatibility")}
            desc={t(
              "Harbor checks the receiving device and uses ffmpeg when the stream needs conversion.",
            )}
          >
            <span className="text-[15px] text-ink-muted">{t("Automatic")}</span>
          </SettingRow>
        </SettingGroup>

        <SettingGroup label={t("Connection")}>
          <BandwidthInput />
        </SettingGroup>

        {isWindowsDesktop() && (
          <SettingGroup label={t("Legacy compatibility option")}>
            <ToggleRow
              label={t("Line-free video mode")}
              sub={t(
                "Forces a compatibility present mode that removes a thin bright line some monitors show at the screen edge. Side effects: 4K playback can drop to a slideshow and HDR content looks dimmer, because this mode bypasses the HDR display path. Leave off unless you see that line. Restart playback to apply.",
              )}
              value={settings.playerD3d11Flip}
              onChange={(v) => update({ playerD3d11Flip: v })}
            />
          </SettingGroup>
        )}
      </div>
    </DesktopOnlyBlock>
  );
}
