import { useState } from "react";
import type { SectionId } from "./shared";
import { Segmented } from "./shared";
import { SettingRow } from "./kit";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { pairedPage } from "./paired-navigation";
import { tabsFor } from "./tab-registry";
import { useSubTabs } from "./sub-tabs";
import { BigPicturePanel } from "./big-picture-panel";
import { HomeTab } from "./library-panel/home-tab";
import { DetailTab } from "./library-panel/detail-tab";
import { QualityPanel } from "./quality-panel";
import { DisplayPanelSelector } from "./player-panel/display-panel-selector";
import { SubtitleStylePanel } from "./player-panel/subtitle-section";
import { BufferSizeSection } from "./mpv-panel/buffer";
import { ColorHdrSection, PictureDialsSection } from "./mpv-panel/dials";
import { Anime4kSection } from "./shaders-panel";
import { SmartPictureSection } from "./shaders-panel/smart-picture-section";

export default function PairedPages({ section }: { section: SectionId }) {
  if (section === "player") return <QualityPanel paired />;
  return <PairedTabs section={section} />;
}
function PairedTabs({ section }: { section: SectionId }) {
  const tabs = tabsFor(section).filter((tab) => pairedPage(section, tab.id));
  const [tab, setTab] = useState(tabs[0]?.id ?? "");
  useSubTabs(tabs, tab, setTab);
  const { settings, update } = useSettings();
  const t = useT();
  return (
    <div key={tab} className="harbor-cascade flex flex-col gap-10">
      {section === "bigPicture" && <BigPicturePanel paired />}
      {section === "library" && tab === "home" && <HomeTab paired />}
      {section === "library" && tab === "detail" && <DetailTab />}
      {section === "subtitles" && <SubtitleStylePanel paired />}
      {section === "mpv" && tab === "network" && <BufferSizeSection paired />}
      {section === "mpv" && tab === "picture" && (
        <>
          <PictureDialsSection />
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
          <DisplayPanelSelector />
          <ColorHdrSection />
        </>
      )}
      {section === "shaders" && tab === "smart" && <SmartPictureSection paired />}
      {section === "shaders" && tab === "anime4k" && <Anime4kSection paired />}
    </div>
  );
}
