import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { Section, ToggleRow } from "./shared";

export function LetterboxdPanel() {
  const t = useT();
  const { settings, update } = useSettings();
  return (
    <Section title={t("Letterboxd")}>
      <ToggleRow
        label={t("Show Letterboxd reviews")}
        sub={t(
          "Load public reviews directly from Letterboxd on movie pages. No account is required.",
        )}
        value={settings.showLetterboxdReviews}
        onChange={(showLetterboxdReviews) => update({ showLetterboxdReviews })}
      />
    </Section>
  );
}
