import { useState } from "react";
import { PLATFORM_NAMES, syncStatusText, useSyncTools } from "@/lib/settings-sync/use-sync-tools";
import { useBpT } from "./bp-i18n";
import { onOff } from "./bp-settings-catalog";
import { BpActionRow, BpOptionRow } from "./bp-settings-parts";

/** Account sync on the TV: the same tools as the settings page, one press each. */
export function BpSyncRows() {
  const t = useBpT();
  const sync = useSyncTools();
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState("");
  const rows: Array<{ id: string; label: string; press: () => void }> = [
    { id: "now", label: t("Sync now"), press: sync.syncNow },
  ];
  if (sync.canApply) {
    rows.push({
      id: "apply",
      label: t(
        asking
          ? "Press again to replace the settings of your other devices"
          : "Apply to all devices",
      ),
      press: () => {
        if (asking && sync.applyAll()) setDone(t("Applied to all devices"));
        setAsking(!asking);
      },
    });
  }
  if (sync.canUndo) {
    rows.push({
      id: "undo",
      label: t("Undo apply to all devices"),
      press: () => {
        sync.undoApply();
        setDone(t("Settings restored"));
      },
    });
  }
  for (const platform of sync.sources) {
    rows.push({
      id: platform,
      label: t("Copy settings from: {device}", { device: t(PLATFORM_NAMES[platform]) }),
      press: () => {
        if (sync.copyFrom(platform)) setDone(t("Settings copied"));
      },
    });
  }
  if (sync.replacedAt > 0) {
    rows.push({
      id: "restore",
      label: t("Restore earlier settings"),
      press: () => {
        if (sync.restore()) setDone(t("Settings restored"));
      },
    });
  }
  const signInsIndex = sync.keys === null ? 1 : 2;
  const paidIndex = signInsIndex + Number(sync.signIns !== null);
  const actionIndex = paidIndex + Number(sync.paid !== null);
  return (
    <>
      <BpOptionRow
        index={0}
        label={t("Sync this device")}
        value={sync.enabled ? "on" : "off"}
        options={onOff(t)}
        autofocus
        onPick={(value) => sync.setEnabled(value === "on")}
        status={done || t(syncStatusText(sync))}
      />
      {sync.keys !== null && (
        <BpOptionRow
          index={1}
          label={t("Sync API keys")}
          autofocus={false}
          value={sync.keys ? "on" : "off"}
          options={onOff(t)}
          onPick={(value) => sync.setKeys(value === "on")}
          status={t(
            "Shares your keys for TMDB, ratings, subtitles and similar services with your other devices through your Harbor account. Turning this off removes them from the account, not from your devices.",
          )}
        />
      )}
      {sync.signIns !== null && (
        <BpOptionRow
          index={signInsIndex}
          label={t("Sync sign-ins")}
          autofocus={false}
          value={sync.signIns ? "on" : "off"}
          options={onOff(t)}
          onPick={(value) => sync.setSignIns(value === "on")}
          status={t("sync.signInsHint")}
        />
      )}
      {sync.paid !== null && (
        <BpOptionRow
          index={paidIndex}
          label={t("Sync paid API keys")}
          autofocus={false}
          value={sync.paid ? "on" : "off"}
          options={onOff(t)}
          onPick={(value) => sync.setPaid(value === "on")}
          status={t("sync.paidHint")}
        />
      )}
      {rows.map((row, i) => (
        <BpActionRow
          key={row.id}
          index={i + actionIndex}
          label={row.label}
          autofocus={false}
          flush
          onPress={row.press}
        />
      ))}
    </>
  );
}
