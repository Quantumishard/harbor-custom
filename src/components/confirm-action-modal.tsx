import { useId, useSyncExternalStore } from "react";
import { ModalShell } from "@/components/modal-shell";
import {
  getConfirmActionState,
  resolveConfirmAction,
  subscribeConfirmAction,
} from "@/lib/confirm-action";
import { useBigPictureActive } from "@/lib/big-picture";
import { useT } from "@/lib/i18n";

export function ConfirmActionModal() {
  const t = useT();
  const titleId = useId();
  const state = useSyncExternalStore(subscribeConfirmAction, getConfirmActionState);
  // Big Picture covers this layer and asks with BpConfirmAction instead.
  const bigPicture = useBigPictureActive();
  if (!state.open || bigPicture) return null;
  return (
    <ModalShell
      closing={false}
      onDismiss={() => resolveConfirmAction(false)}
      width={440}
      // Questions can come from the readers and menus, which sit above other dialogs.
      backdropClassName="z-[10001]! bg-black/50"
      labelledBy={titleId}
    >
      <div className="min-h-0 overflow-y-auto px-6 pt-6">
        {state.title ? (
          <>
            <h2 id={titleId} className="text-[17px] font-semibold tracking-tight text-ink">
              {state.title}
            </h2>
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-subtle">{state.message}</p>
          </>
        ) : (
          <p
            id={titleId}
            className="whitespace-pre-line text-[14px] font-medium leading-relaxed text-ink [overflow-wrap:anywhere]"
          >
            {state.message}
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 px-6 pb-6 pt-5">
        <button
          type="button"
          autoFocus
          onClick={() => resolveConfirmAction(false)}
          className="harbor-press-pop h-9 rounded-md bg-elevated px-4 text-[12.5px] font-semibold text-ink-muted transition-colors hover:text-ink"
        >
          {state.notice ? t("Got it") : t("common.cancel")}
        </button>
        {!state.notice && (
          <button
            type="button"
            onClick={() => resolveConfirmAction(true)}
            className={
              state.destructive
                ? "harbor-press-pop h-9 rounded-md bg-danger px-4 text-[12.5px] font-semibold text-white transition-opacity hover:opacity-90"
                : "harbor-press-pop h-9 rounded-md bg-ink px-4 text-[12.5px] font-semibold text-canvas transition-opacity hover:opacity-90"
            }
          >
            {state.confirmLabel ?? t("common.confirm")}
          </button>
        )}
      </div>
    </ModalShell>
  );
}
