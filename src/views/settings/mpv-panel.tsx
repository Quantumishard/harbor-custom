import { ProcessorHdrControls } from "@/components/player/processor-hdr-controls";
import { ProcessorSettings, ProcessorToggle } from "./mpv-panel/processor";
import { useState } from "react";
import { isAndroid } from "@/lib/platform";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { Section, Segmented, ToggleRow } from "./shared";
import { SettingRow } from "./kit";
import { isTauri } from "./player-panel/internals";
import { QualityProfile } from "./mpv-panel/profile";
import { BufferSizeSection } from "./mpv-panel/buffer";
import { DiskCacheSection } from "./mpv-panel/disk-cache";
import { PictureDialsSection, ColorHdrSection } from "./mpv-panel/dials";
import { AdvancedMpvSection } from "./mpv-panel/advanced";
import { useSubTabs } from "./sub-tabs";

type Tab = "quality" | "picture" | "network" | "advanced";

export function MpvPanel() {
  const { settings, update } = useSettings();
  const t = useT();
  const phone = isAndroid();
  const [tab, setTab] = useState<Tab>(isTauri ? "quality" : "picture");
  useSubTabs(
    isTauri
      ? [
          { id: "quality", label: t("Quality") },
          { id: "picture", label: t("Picture") },
          { id: "network", label: t("Network") },
          {
            id: "advanced",
            label: phone ? t("Engine Directives (mpv.conf)") : t("Engine & Scripts"),
          },
        ]
      : [
          { id: "picture", label: t("Picture") },
          { id: "network", label: t("Network") },
        ],
    tab,
    (id) => setTab(id as Tab),
  );

  if (!isTauri) {
    const page = tab === "network" ? "network" : "picture";
    return (
      <div key={page} className="harbor-cascade flex flex-col gap-10">
        <ProcessorSettings page={page}>
          {page === "picture" ? (
            <>
              <PictureDialsSection processor />
              <ColorHdrSection>
                <ProcessorHdrControls Toggle={ProcessorToggle} />
              </ColorHdrSection>
            </>
          ) : (
            <BufferSizeSection paired />
          )}
        </ProcessorSettings>
      </div>
    );
  }

  return (
    <div key={tab} className="harbor-cascade flex flex-col gap-10">
      {tab === "quality" && (
        <>
          <Section
            title={t("Picture quality")}
            subtitle={t(
              "Balance picture quality and performance. Changes apply to the next video you play.",
            )}
          >
            <QualityProfile />
          </Section>

          <Section title={t("Hardware acceleration")}>
            <SettingRow
              wide
              label={t("Hardware acceleration")}
              desc={
                phone && settings.mpvHwdec === "auto"
                  ? "MediaCodec → MediaCodec (copy) → CPU"
                  : settings.mpvHwdec === "off"
                    ? t(
                        "Uses the processor to decode video. Try this if hardware decoding causes picture problems.",
                      )
                    : settings.mpvHwdec === "on"
                      ? t(
                          "Always requests hardware decoding. Switch back to Auto if a video will not play.",
                        )
                      : t(
                          "Uses the graphics card when supported, with a processor fallback. Recommended for most computers.",
                        )
              }
            >
              <Segmented
                value={settings.mpvHwdec ?? "auto"}
                options={[
                  { value: "auto", label: "Auto" },
                  { value: "on", label: t("Force on") },
                  { value: "off", label: t("Off (use CPU)") },
                ]}
                onChange={(v) => update({ mpvHwdec: v })}
              />
            </SettingRow>
          </Section>

          <Section
            title={t("Compatibility")}
            subtitle={t(
              "Try these if video shows a black screen, incorrect colors, or other picture problems.",
            )}
          >
            <SettingRow
              wide
              label={t("Renderer")}
              desc={
                settings.mpvRenderer === "gpu"
                  ? t(
                      "Uses the older GPU renderer for graphics cards that have trouble with the modern renderer.",
                    )
                  : t("Uses the modern GPU renderer for higher-quality video processing.")
              }
            >
              <Segmented
                value={settings.mpvRenderer ?? "gpu-next"}
                options={[
                  { value: "gpu-next", label: t("GPU next") },
                  { value: "gpu", label: t("GPU (compatibility)") },
                ]}
                onChange={(v) => update({ mpvRenderer: v })}
              />
            </SettingRow>
            {phone && (
              <SettingRow wide label={t("HDR output")}>
                <Segmented
                  value={settings.playerHdrToSdr ? "sdr" : "auto"}
                  options={[
                    { value: "auto", label: t("Default") },
                    { value: "sdr", label: t("Force SDR") },
                  ]}
                  onChange={(v) => update({ playerHdrToSdr: v === "sdr" })}
                />
              </SettingRow>
            )}
            <ToggleRow
              label={t("Simple color mode")}
              sub={t(
                "Converts video to 8-bit color for compatibility with older graphics cards. This disables HDR.",
              )}
              value={settings.mpvForceYuv420p === true}
              onChange={(v) => update({ mpvForceYuv420p: v })}
            />
          </Section>
        </>
      )}
      {tab === "picture" && (
        <>
          <PictureDialsSection />
          <ColorHdrSection />
        </>
      )}
      {tab === "network" && (
        <>
          <BufferSizeSection />
          {isTauri && <DiskCacheSection />}
        </>
      )}
      {tab === "advanced" && <AdvancedMpvSection />}
    </div>
  );
}
