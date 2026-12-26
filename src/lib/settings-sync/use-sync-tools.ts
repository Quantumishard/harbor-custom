import { useState } from "react";
import { setSecretSwitch, useSecretSwitches } from "@/lib/account/secret-sync";
import { useSyncEnabled, setSyncEnabled } from "@/lib/profile-sync/preference";
import { flushSyncNow, requestSyncPull } from "@/lib/profile-sync/scheduler";
import { useSyncStatus } from "@/lib/profile-sync/use-sync-status";
import { useSettings } from "@/lib/settings";
import type { Settings } from "@/lib/settings/types";
import { activeProfileId } from "@/lib/active-profile-id";
import { applyToAll, canApplyToAll, undoApplyToAll } from "./apply-to-all";
import {
  copyFromPlatform,
  copySources,
  dismissCopyOffer,
  readLastApplied,
  replacedSettingsAt,
  restoreReplacedSettings,
  writeLastApplied,
} from "./copy-platform";
import type { SyncPlatform } from "./platform";
import { keysArePrivate } from "./synced-keys";

/** What the desktop, phone and TV sync pages can show and do. */
export function useSyncTools() {
  const enabled = useSyncEnabled();
  const secrets = useSecretSwitches();
  const status = useSyncStatus();
  const { settings, update } = useSettings();
  const [, refresh] = useState(0);
  const act = <A extends unknown[], R>(fn: (...args: A) => R) => {
    return (...args: A): R => {
      const result = fn(...args);
      refresh((n) => n + 1);
      return result;
    };
  };
  const connected = enabled && status.armed;
  return {
    enabled,
    status,
    setEnabled: setSyncEnabled,
    ...secrets,
    setSignIns: (on: boolean) => void setSecretSwitch("signIns", on),
    setPaid: (on: boolean) => void setSecretSwitch("paid", on),
    /** Null for a profile whose keys never go to the account, so there is nothing to switch. */
    keys: keysArePrivate(activeProfileId()) ? null : settings.syncApiKeys,
    setKeys: (syncApiKeys: boolean) => update({ syncApiKeys }),
    canApply: connected && canApplyToAll(),
    canUndo: connected && !!readLastApplied(),
    sources: connected ? copySources() : [],
    replacedAt: connected ? replacedSettingsAt() : 0,
    syncNow: () => {
      flushSyncNow();
      requestSyncPull();
    },
    applyAll: act((keys?: ReadonlyArray<keyof Settings>) => {
      const applied = applyToAll(keys);
      if (applied) writeLastApplied(applied);
      return !!applied;
    }),
    undoApply: act(() => {
      const applied = readLastApplied();
      if (!applied) return;
      undoApplyToAll(applied);
      writeLastApplied(null);
    }),
    copyFrom: act((platform: SyncPlatform) => {
      dismissCopyOffer();
      return copyFromPlatform(platform);
    }),
    restore: act(restoreReplacedSettings),
  };
}

export type SyncTools = ReturnType<typeof useSyncTools>;

/** The state of sync as a phrase to translate. */
export function syncStatusText({ enabled, status }: Pick<SyncTools, "enabled" | "status">): string {
  if (!enabled) return "Sync is off on this device.";
  if (status.phase === "off" || status.phase === "signed-out" || status.phase === "no-refresh") {
    return "Sign in to your Harbor account to sync.";
  }
  if (status.lastError) return "Could not reach Harbor. Your changes are kept and sync later.";
  if (status.tooLarge) return "Some lists are too long to sync. They stay on this device.";
  if (status.phase !== "idle" || status.queued > 0) return "Syncing…";
  return "Up to date";
}

export const PLATFORM_NAMES: Record<SyncPlatform, string> = {
  desktop: "Computers",
  phone: "Phones",
  tv: "TVs",
};
