import { useSyncExternalStore } from "react";
import {
  getConfirmActionState,
  resolveConfirmAction,
  subscribeConfirmAction,
} from "@/lib/confirm-action";
import { BpConfirm } from "./bp-confirm";
import { useBpT } from "./bp-i18n";

const cancel = () => resolveConfirmAction(false);
const confirm = () => resolveConfirmAction(true);

/** Asks what the shared actions ask through confirmAction, with buttons a remote can reach. */
export function BpConfirmAction() {
  const t = useBpT();
  const state = useSyncExternalStore(subscribeConfirmAction, getConfirmActionState);
  if (!state.open) return null;
  return (
    <BpConfirm
      title={state.title ?? state.message}
      body={state.title ? state.message : undefined}
      cancelLabel={state.notice ? t("Got it") : t("common.cancel")}
      confirmLabel={state.notice ? undefined : (state.confirmLabel ?? t("common.confirm"))}
      onCancel={cancel}
      onConfirm={confirm}
      width="720px"
    />
  );
}
