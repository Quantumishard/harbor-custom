import type { ReactNode } from "react";
import { Dropdown } from "@/components/dropdown";
import { isChristmasSeason } from "@/lib/christmas-season";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import type { Settings } from "@/lib/settings/types";
import { isSpooktoberSeason } from "@/lib/spooktober-season";
import { Moon, Snowflake } from "../icons";
import { SettingGroup, SettingRow } from "../kit";
import { Section } from "../shared";

type SeasonalBanner = NonNullable<Settings["spooktoberBanner"]>;

function SeasonalBannerRow({
  label,
  desc,
  icon,
  value,
  onChange,
}: {
  label: string;
  desc: string;
  icon: ReactNode;
  value: SeasonalBanner | undefined;
  onChange: (value: SeasonalBanner) => void;
}) {
  const t = useT();
  return (
    <SettingRow label={label} desc={desc} icon={icon}>
      <Dropdown
        value={value ?? "small"}
        options={[
          { value: "disabled", label: t("Disabled") },
          { value: "small", label: t("seasonal.settings.small") },
          { value: "below-hero", label: t("seasonal.settings.belowHero") },
        ]}
        onChange={(next) => onChange(next as SeasonalBanner)}
      />
    </SettingRow>
  );
}

/** "Seasonal events": one banner row for the season that is running, and nothing out of season. */
export function SeasonalEventsSection() {
  const t = useT();
  const { settings, update } = useSettings();
  const spooktoberSeason = isSpooktoberSeason();
  const christmasSeason = isChristmasSeason();
  if (!spooktoberSeason && !christmasSeason) return null;
  return (
    <Section title={t("seasonal.settings.title")} subtitle={t("seasonal.settings.subtitle")}>
      <SettingGroup>
        {spooktoberSeason && (
          <SeasonalBannerRow
            label={t("Spooktober banner")}
            desc={t("seasonal.settings.bannerDescription")}
            icon={<Moon size={18} />}
            value={settings.spooktoberBanner}
            onChange={(spooktoberBanner) => update({ spooktoberBanner })}
          />
        )}
        {christmasSeason && (
          <SeasonalBannerRow
            label={t("christmas.settings.banner")}
            desc={t("christmas.settings.bannerDescription")}
            icon={<Snowflake size={18} />}
            value={settings.christmasBanner}
            onChange={(christmasBanner) => update({ christmasBanner })}
          />
        )}
      </SettingGroup>
    </Section>
  );
}
