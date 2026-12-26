import { isAndroidSettings } from "../desktop-only";
import { useT } from "@/lib/i18n";
import { ProcessorSettings } from "../mpv-panel/processor";
import { isTauri } from "../player-panel/internals";
import { PlayerEnginePanel } from "../player-panel";
import { ROW_DESC, Section } from "../shared";

export function EngineTab() {
  const t = useT();
  if (!isTauri)
    return (
      <div className="flex flex-col gap-10">
        <Section title={t("Player engine")} bare>
          <p className={ROW_DESC}>
            HTML5 ·{" "}
            {t("Native webview playback. Smooth and integrated, but limited codec coverage.")}
          </p>
        </Section>
        <ProcessorSettings />
      </div>
    );
  return (
    <Section title={t("Player engine")} bare>
      <div className="flex flex-col gap-[11px]">
        {!isAndroidSettings() && (
          <p className={`max-w-[70ch] ${ROW_DESC}`}>
            {t(
              "HTML5 plays everything WebView2 supports. mpv handles TrueHD, DTS-HD, AV1, weird containers, and HDR. Auto picks based on the source.",
            )}
          </p>
        )}
        <PlayerEnginePanel />
      </div>
    </Section>
  );
}
