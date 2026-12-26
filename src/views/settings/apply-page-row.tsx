import { useState } from "react";
import { emitListToast } from "@/components/lists/list-toast";
import { useT } from "@/lib/i18n";
import { useSyncTools } from "@/lib/settings-sync/use-sync-tools";
import { ApplyToAllDialog } from "./account/sync-tab";
import { ROW_ACTION, SettingRow } from "./kit";
import { PAGE_SETTINGS } from "./page-settings";
import type { SectionId } from "./shared";

/** Ends every settings page whose settings each kind of device keeps for itself. */
export function ApplyPageRow({ section, title }: { section: SectionId; title: string }) {
  const t = useT();
  const sync = useSyncTools();
  const [asking, setAsking] = useState(false);
  const keys = PAGE_SETTINGS[section];
  if (!keys || !sync.canApply) return null;
  return (
    <div className="mt-10 border-t border-edge-soft pt-4">
      <SettingRow
        label={t("Use this page on all your devices")}
        desc={t(
          "Covers everything under {page}. Computers, phones and TVs keep these settings separately.",
          { page: title },
        )}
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
        <button type="button" className={ROW_ACTION} onClick={() => setAsking(true)}>
          {t("Apply to all devices")}
        </button>
      </SettingRow>
      <ApplyToAllDialog
        open={asking}
        onClose={() => setAsking(false)}
        onApply={() => {
          setAsking(false);
          if (sync.applyAll(keys)) emitListToast(t("Applied to all devices"));
        }}
      />
    </div>
  );
}
