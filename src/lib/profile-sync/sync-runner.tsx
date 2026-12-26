import { useEffect } from "react";
import { startSecretSync } from "@/lib/account/secret-sync";
import { useProfiles } from "@/lib/profiles";
import { AccountPairedToast } from "@/components/account-paired-toast";
import "@/lib/layout-sync/register";
import {
  prepareAccountPairing,
  refreshAccountPairings,
  registerDevicesSection,
} from "@/lib/devices/account-pairing";
import { hydrateCustomThemes } from "@/lib/custom-themes";
import { deviceOptions, subscribeDevices } from "@/lib/devices/network";
import { subscribeUnpaired } from "@/lib/devices/unpaired";
import { subscribeSecretsSettled } from "@/lib/secret-store";
import { primaryAccountId, subscribeAuthor } from "@/lib/theme-auth";
import { markSectionDirty, requestSyncPull, runProfileSync } from "./scheduler";
import { subscribeSyncEnabled } from "./preference";

/** Pairing joins sync once the device has its key, then follows the account and both switches. */
function runAccountPairing(): () => void {
  let stopped = false;
  let sharing = deviceOptions().syncPairings;
  let account = primaryAccountId();
  const cleanups: Array<() => void> = [];
  const changed = () => {
    void refreshAccountPairings();
    markSectionDirty("devices");
  };
  cleanups.push(
    subscribeSecretsSettled(() => {
      void prepareAccountPairing()
        .then((ready) => {
          if (!ready || stopped) return;
          registerDevicesSection();
          requestSyncPull();
          cleanups.push(
            subscribeUnpaired(changed),
            subscribeSyncEnabled(changed),
            subscribeAuthor(() => {
              if (primaryAccountId() === account) return;
              account = primaryAccountId();
              void refreshAccountPairings();
            }),
            subscribeDevices(() => {
              if (deviceOptions().syncPairings === sharing) return;
              sharing = deviceOptions().syncPairings;
              changed();
            }),
          );
        })
        .catch((error) => console.warn("[devices] account pairing unavailable", error));
    }),
  );
  return () => {
    stopped = true;
    for (const fn of cleanups.splice(0)) fn();
  };
}

/** Mount once, high in the tree, inside ProfilesProvider. */
export function ProfileSyncRunner() {
  const { updateProfile } = useProfiles();
  useEffect(() => {
    let stop: (() => void) | null = null;
    let left = false;
    // The theme in use is read by its id, so the saved themes have to be there first.
    // So have the API keys, or this device would look as if it had none.
    let stopSecrets: (() => void) | undefined;
    const settled = new Promise<void>((resolve) => {
      subscribeSecretsSettled(() => {
        if (!left)
          stopSecrets = startSecretSync((id) => updateProfile(id, { shareStremioWith: null }));
        resolve();
      });
    });
    void Promise.allSettled([hydrateCustomThemes(), settled]).then(() => {
      if (left) return;
      const stopSync = runProfileSync();
      const stopPairing = runAccountPairing();
      stop = () => {
        stopPairing();
        stopSync();
      };
    });
    return () => {
      left = true;
      stopSecrets?.();
      stop?.();
    };
  }, [updateProfile]);
  return <AccountPairedToast />;
}
