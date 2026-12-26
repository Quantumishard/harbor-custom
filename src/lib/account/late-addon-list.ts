import { cachedUserAddons, userAddonsMissing } from "@/lib/addons";
import { readActiveStremioAuthKey, resolveEffectiveStremioAuthKey } from "@/lib/auth";
import { PAUSES_MS } from "@/lib/recent-failures";

/**
 * Asks again for the add-ons of an account that did not answer. Without this, one missed answer at
 * the start leaves Home, search and the catalogs without them until Harbor is closed.
 */
export function startAddonListRepair(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let misses = 0;

  const reset = () => {
    clearTimeout(timer);
    timer = undefined;
    misses = 0;
  };
  const ask = () => {
    timer = undefined;
    const authKey = resolveEffectiveStremioAuthKey(readActiveStremioAuthKey());
    if (authKey) void cachedUserAddons(authKey).catch(() => {});
  };
  const onMissing = () => {
    if (timer !== undefined) return;
    timer = setTimeout(ask, PAUSES_MS[Math.min(misses, PAUSES_MS.length - 1)]);
    misses += 1;
  };
  const onOnline = () => {
    if (timer === undefined) return;
    reset();
    ask();
  };

  const events: Array<[string, () => void]> = [
    ["harbor:account-addons-missing", onMissing],
    ["harbor:account-addons-arrived", reset],
    ["harbor:active-profile-changed", reset],
    ["online", onOnline],
  ];
  for (const [event, run] of events) window.addEventListener(event, run);
  if (userAddonsMissing()) onMissing();
  return () => {
    reset();
    for (const [event, run] of events) window.removeEventListener(event, run);
  };
}
