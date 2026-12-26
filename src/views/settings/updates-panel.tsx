import { usesAndroidMpv, isWebOsTv } from "@/lib/platform";
import { useDeviceUpdate } from "@/lib/updater/device-updates";
import { DeviceReleaseQr } from "@/components/update/device-release-qr";
import { ROW_ACTION, SettingRow } from "./kit";
import { RotateCw } from "./icons";
import { useT } from "@/lib/i18n";
import { ExperimentalChangelog } from "@/components/update/experimental-changelog";
import { useInAppUpdatesSupported } from "@/lib/updater/in-app-updates";
import { Section } from "./shared";
import { ModifyInstallationRow, UpdatesRow } from "./advanced-panel";
import { RollbackRow } from "./rollback-row";
import { BuildFeedback } from "./build-feedback";
import { BackupRow } from "./backup-row";
import { SettingsRecoverRow } from "./settings-recover-row";
import { readBetaReturnContext } from "@/lib/updater/beta-return";

export function UpdatesPanel() {
  const t = useT();
  const supportsInAppUpdates = useInAppUpdatesSupported();
  const experimentalInstalled = readBetaReturnContext(__APP_VERSION__) !== null;

  return (
    <>
      <ExperimentalChangelog />
      {(usesAndroidMpv() || isWebOsTv()) && <DeviceUpdates />}
      {!usesAndroidMpv() && !isWebOsTv() && supportsInAppUpdates && (
        <Section
          title={t("Updates")}
          subtitle={t(
            "Harbor checks its GitHub releases for new versions and installs them in place. Nothing installs until you choose to, and a dismissed update never nags you again.",
          )}
        >
          <UpdatesRow />
          <ModifyInstallationRow />
          {!experimentalInstalled && <RollbackRow />}
          <BuildFeedback />
        </Section>
      )}

      <Section
        title={t("Backup & restore")}
        subtitle={t(
          "Export your entire Harbor setup to a single file, then restore it on a new computer or keep it as a backup. Everything is included except your Stremio sign-in.",
        )}
      >
        <SettingsRecoverRow />
        <BackupRow />
      </Section>
    </>
  );
}

function DeviceUpdates() {
  const t = useT();
  const { label, description, action, activate, busy, update } = useDeviceUpdate();
  return (
    <Section title={t("Updates")}>
      <SettingRow icon={<RotateCw size={20} />} label={label} desc={description}>
        <button
          className={ROW_ACTION}
          type="button"
          aria-disabled={busy}
          onClick={() => void activate()}
        >
          {action}
        </button>
      </SettingRow>
      {update && <DeviceReleaseQr update={update} />}
      {usesAndroidMpv() && <SettingRow desktopOnly label={t("Modify installation")} />}
    </Section>
  );
}
