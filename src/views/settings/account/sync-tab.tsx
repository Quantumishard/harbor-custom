import { useState } from "react";
import { emitListToast } from "@/components/lists/list-toast";
import { supportsAccountPairing } from "@/lib/devices/account-pairing";
import { configureDevices, useDevices } from "@/lib/devices/network";
import { useT } from "@/lib/i18n";
import { PLATFORM_NAMES, syncStatusText, useSyncTools } from "@/lib/settings-sync/use-sync-tools";
import { ModalButton, ROW_ACTION, ROW_ACTION_PRIMARY, SettingRow, SettingsModal } from "../kit";
import { ROW_DESC, Section, ToggleRow } from "../shared";

export function ApplyToAllDialog({
  open,
  onClose,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  onApply: () => void;
}) {
  const t = useT();
  return (
    <SettingsModal
      open={open}
      onClose={onClose}
      title={t("Apply to all devices?")}
      actions={
        <>
          <ModalButton ghost onClick={onClose}>
            {t("Cancel")}
          </ModalButton>
          <ModalButton onClick={onApply}>{t("Apply to all devices")}</ModalButton>
        </>
      }
    >
      <p className={ROW_DESC}>
        {t(
          "Your other computers, phones and TVs take over these settings from this device. You can undo this under Account, Sync.",
        )}
      </p>
    </SettingsModal>
  );
}

export function SyncTab() {
  const t = useT();
  const sync = useSyncTools();
  const { options } = useDevices();
  const [asking, setAsking] = useState(false);
  const date = (at: number) => new Date(at).toLocaleDateString();
  return (
    <>
      <Section
        title={t("Harbor sync")}
        subtitle={t("The same Harbor on every device you sign in on.")}
      >
        <ToggleRow
          label={t("Sync this device")}
          sub={t("sync.deviceHint")}
          value={sync.enabled}
          onChange={sync.setEnabled}
        />
        <SettingRow label={t("Status")} desc={t(syncStatusText(sync))}>
          <button
            type="button"
            className={ROW_ACTION}
            disabled={!sync.enabled || !sync.status.armed}
            onClick={sync.syncNow}
          >
            {t("Sync now")}
          </button>
        </SettingRow>
        {sync.keys !== null && (
          <ToggleRow
            label={t("Sync API keys")}
            sub={t(
              "Shares your keys for TMDB, ratings, subtitles and similar services with your other devices through your Harbor account. Turning this off removes them from the account, not from your devices.",
            )}
            value={sync.keys}
            onChange={sync.setKeys}
          />
        )}
        {sync.signIns !== null && (
          <ToggleRow
            label={t("Sync sign-ins")}
            sub={t("sync.signInsHint")}
            value={sync.signIns}
            onChange={sync.setSignIns}
          />
        )}
        {sync.paid !== null && (
          <ToggleRow
            label={t("Sync paid API keys")}
            sub={t("sync.paidHint")}
            value={sync.paid}
            onChange={sync.setPaid}
          />
        )}
        {supportsAccountPairing() && (
          <ToggleRow
            label={t("devices.syncPairings")}
            sub={t("devices.syncPairingsHint")}
            value={options.syncPairings}
            onChange={(syncPairings) => configureDevices({ syncPairings })}
          />
        )}
      </Section>
      <Section
        title={t("Settings on other devices")}
        subtitle={t(
          "Computers, phones and TVs each keep their own theme, layout and player settings.",
        )}
      >
        <SettingRow
          label={t("Apply to all devices")}
          desc={t("Gives your other computers, phones and TVs all settings of this device.")}
        >
          {sync.canUndo && (
            <button
              type="button"
              className={ROW_ACTION}
              onClick={() => {
                sync.undoApply();
                emitListToast(t("Settings restored"));
              }}
            >
              {t("Undo")}
            </button>
          )}
          <button
            type="button"
            className={ROW_ACTION_PRIMARY}
            disabled={!sync.canApply}
            onClick={() => setAsking(true)}
          >
            {t("Apply to all devices")}
          </button>
        </SettingRow>
        {sync.sources.length > 0 && (
          <SettingRow
            label={t("Copy settings to this device")}
            desc={t("Uses the settings of your other kind of device here.")}
          >
            {sync.sources.map((platform) => (
              <button
                key={platform}
                type="button"
                className={ROW_ACTION}
                onClick={() => {
                  if (sync.copyFrom(platform)) emitListToast(t("Settings copied"));
                }}
              >
                {t(PLATFORM_NAMES[platform])}
              </button>
            ))}
          </SettingRow>
        )}
        {sync.replacedAt > 0 && (
          <SettingRow
            label={t("Earlier settings of this device")}
            desc={t("Replaced on {date}.", { date: date(sync.replacedAt) })}
          >
            <button
              type="button"
              className={ROW_ACTION}
              onClick={() => {
                if (sync.restore()) emitListToast(t("Settings restored"));
              }}
            >
              {t("Restore")}
            </button>
          </SettingRow>
        )}
      </Section>
      <ApplyToAllDialog
        open={asking}
        onClose={() => setAsking(false)}
        onApply={() => {
          setAsking(false);
          if (sync.applyAll()) emitListToast(t("Applied to all devices"));
        }}
      />
    </>
  );
}
