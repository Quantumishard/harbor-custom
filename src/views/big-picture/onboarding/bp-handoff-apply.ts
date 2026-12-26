import { useCallback } from "react";
import { activeProfileId } from "@/lib/active-profile-id";
import { readSettingsFor } from "@/lib/layout-sync/store";
import { currentAuthor } from "@/lib/theme-auth";
import { useAuth } from "@/lib/auth";
import { signInWithHandoff } from "@/lib/account/identity";
import { useSettings } from "@/lib/settings";
import type { HandoffPayload } from "@/lib/tv-handoff/handoff-protocol";

/**
 * Turns a delivery from the phone into live state on this TV. The transport
 * hands these up already bound to a claimed client, so the only job here is to
 * put each value where the rest of Harbor reads it. Throwing refuses the step,
 * which the phone sees as `applyFailed` and can retry.
 */
export function useHandoffApply() {
  const { update } = useSettings();
  const { user, signInWithKey } = useAuth();

  return useCallback(
    async (payload: HandoffPayload, current: () => boolean) => {
      if (!current()) throw new Error("Setup ended");
      if (payload.step === "tmdb") {
        if (!readSettingsFor(activeProfileId())?.tmdbKey.trim())
          update({ tmdbKey: payload.key.trim() });
        return;
      }
      if (payload.step === "stremio") {
        if (!user) await signInWithKey(payload.authKey, current);
        return;
      }
      if (!currentAuthor())
        await signInWithHandoff(payload.session, payload.refresh ?? null, current);
    },
    [update, user, signInWithKey],
  );
}
