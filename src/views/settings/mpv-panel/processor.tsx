import type { ReactNode } from "react";
import {
  configureDevices,
  processors,
  supportsProcessorBuffer,
  useDevices,
} from "@/lib/devices/network";
import { useT } from "@/lib/i18n";
import { useView } from "@/lib/view";
import { ROW_ACTION, SettingRow } from "../kit";
import { Section, ToggleRow } from "../shared";

export function ProcessorToggle({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (on: boolean) => void;
}) {
  return <ToggleRow label={label} value={value} onChange={change} />;
}

export function ProcessorSettings({
  page,
  children,
}: {
  page?: "picture" | "network";
  children?: ReactNode;
}) {
  const t = useT();
  const { setView } = useView();
  const { options } = useDevices();
  const host = processors()[0];
  const offline = options.process && options.processingPeers.length > 0 && !host;
  const active = options.process && host;
  const unsupported = active && page === "network" && !supportsProcessorBuffer(active);
  const devices = () => setView("devices");
  return (
    <>
      <Section title={t("Video processing")}>
        <SettingRow
          label={host?.name || t(offline ? "Processor offline" : "Process HTML5 video")}
          desc={
            host
              ? undefined
              : t(
                  "Enable network sharing on your processor. Keep both devices on the same trusted network.",
                )
          }
        >
          <button type="button" className={ROW_ACTION} onClick={devices}>
            {t("nav.devices")}
          </button>
        </SettingRow>
        {host && (
          <ToggleRow
            label={t("Process HTML5 video")}
            value={options.process}
            onChange={(process) => configureDevices({ process })}
          />
        )}
      </Section>
      {page &&
        (active && !unsupported ? (
          children
        ) : (
          <div className="flex flex-col gap-2">
            {(page === "network"
              ? [t("Buffer size")]
              : [t("Picture adjustments"), t("Color & HDR")]
            ).map((label) => (
              <button
                key={label}
                type="button"
                className="rounded-[10px] bg-elevated px-4 py-4 text-start text-ink-muted focus-visible:ring-2 focus-visible:ring-accent"
                aria-label={label + " · " + t("nav.devices")}
                onClick={devices}
              >
                <span className="opacity-60">{label}</span>
              </button>
            ))}
          </div>
        ))}
    </>
  );
}
