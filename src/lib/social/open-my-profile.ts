import { fetchMe } from "@/lib/account/identity";
import { OWN_PROFILE, requestOpenProfile } from "@/lib/social/open-profile";
import { currentAuthor } from "@/lib/theme-auth";
import { captureSocialActor, assertSocialActor } from "./action-actor";
import { isNuvioProviderActive } from "@/lib/active-profile-id";
import { loadNuvioState } from "@/lib/nuvio/nuvio-client";

export async function openMyProfile(fallbackHandle?: string | null): Promise<boolean> {
  if (!currentAuthor() && isNuvioProviderActive() && loadNuvioState().session?.access_token) {
    requestOpenProfile(OWN_PROFILE, { isMyProfile: true });
    return true;
  }

  const actor = captureSocialActor();
  let handle = (currentAuthor()?.handle || fallbackHandle || "").trim();
  if (!handle) {
    await fetchMe().catch(() => {});
    assertSocialActor(actor);
    handle = (currentAuthor()?.handle || "").trim();
  }
  if (!handle) return false;
  assertSocialActor(actor);
  requestOpenProfile(handle, { isMyProfile: true });
  return true;
}
