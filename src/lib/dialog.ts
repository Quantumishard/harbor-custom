import { canConfirmAction, confirmAction, type ConfirmActionOptions } from "./confirm-action";

export async function confirmDialog(
  msg: string,
  how?: Pick<ConfirmActionOptions, "confirmLabel" | "destructive">,
): Promise<boolean> {
  if (canConfirmAction()) return confirmAction({ message: msg, ...how });
  if ("__TAURI_INTERNALS__" in window) {
    const { confirm } = await import("@tauri-apps/plugin-dialog");
    return confirm(msg);
  }
  return window.confirm(msg);
}

export async function alertDialog(msg: string): Promise<void> {
  if (canConfirmAction()) {
    await confirmAction({ message: msg, notice: true });
    return;
  }
  if ("__TAURI_INTERNALS__" in window) {
    const { message } = await import("@tauri-apps/plugin-dialog");
    await message(msg);
    return;
  }
  window.alert(msg);
}
