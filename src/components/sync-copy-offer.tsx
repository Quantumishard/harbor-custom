import { useEffect, useState } from "react";
import { emitListToast } from "@/components/lists/list-toast";
import { useT } from "@/lib/i18n";
import { dismissCopyOffer, shouldOfferCopy } from "@/lib/settings-sync/copy-platform";
import { syncPlatform } from "@/lib/settings-sync/platform";
import { PLATFORM_NAMES, useSyncTools } from "@/lib/settings-sync/use-sync-tools";
import { ModalButton, SettingsModal } from "@/views/settings/kit";
import { ROW_DESC } from "@/views/settings/shared";

/** Asks once on the first phone or computer of an account that already has other devices. */
export function SyncCopyOffer() {
  const t = useT();
  const sync = useSyncTools();
  const [open, setOpen] = useState(false);
  const settled = sync.enabled && sync.status.phase === "idle" && sync.status.queued === 0;
  useEffect(() => {
    if (settled && syncPlatform() !== "tv" && shouldOfferCopy()) setOpen(true);
  }, [settled]);
  const close = () => {
    dismissCopyOffer();
    setOpen(false);
  };
  return (
    <SettingsModal
      open={open}
      onClose={close}
      title={t("Copy settings to this device?")}
      actions={
        <>
          <ModalButton ghost onClick={close}>
            {t("Not now")}
          </ModalButton>
          {sync.sources.map((platform) => (
            <ModalButton
              key={platform}
              onClick={() => {
                if (sync.copyFrom(platform)) emitListToast(t("Settings copied"));
                setOpen(false);
              }}
            >
              {t(PLATFORM_NAMES[platform])}
            </ModalButton>
          ))}
        </>
      }
    >
      <p className={ROW_DESC}>
        {t(
          "Your Harbor account has settings from another kind of device. Copy its theme, layout and player settings, or keep what this device has.",
        )}
      </p>
    </SettingsModal>
  );
}
