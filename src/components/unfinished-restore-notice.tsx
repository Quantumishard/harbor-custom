import { useEffect, useId, useState } from "react";
import { ModalShell } from "@/components/modal-shell";
import { useT } from "@/lib/i18n";
import { forgetUnfinishedRestore, hadUnfinishedRestore } from "@/lib/unfinished-restore";

/** Says after the start that the restore before it did not finish. */
export function UnfinishedRestoreNotice() {
  const t = useT();
  const titleId = useId();
  const [open, setOpen] = useState(hadUnfinishedRestore);
  useEffect(forgetUnfinishedRestore, []);
  if (!open) return null;
  const close = () => setOpen(false);
  return (
    <ModalShell closing={false} onDismiss={close} width={440} labelledBy={titleId}>
      <div role="alert" className="px-6 pt-6">
        <h2 id={titleId} className="text-[17px] font-semibold tracking-tight text-ink">
          {t("Restore from a backup")}
        </h2>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
          {t(
            "Restore did not finish. Some settings may already have changed. Free some storage, then try again.",
          )}
        </p>
      </div>
      <div className="flex justify-end px-6 pb-6 pt-5">
        <button
          type="button"
          autoFocus
          onClick={close}
          className="harbor-press-pop h-9 rounded-md bg-ink px-4 text-[12.5px] font-semibold text-canvas transition-opacity hover:opacity-90"
        >
          {t("Got it")}
        </button>
      </div>
    </ModalShell>
  );
}
